/**
 * ConnectionMonitor
 *
 * Transport-agnostic grace-period state machine shared by every Yjs transport.
 * A fresh monitor starts life disconnected, so an initial page load that never
 * connects is treated exactly like a mid-session drop. When the connection
 * stays down past the grace period it reports the failure to Sentry once per
 * stuck episode; on every episode it also feeds PostHog an outcome
 * (connected / failed) so the failure rate has a denominator rather than just
 * an absolute count. It runs independently of any UI status listener.
 *
 * The transports differ only in what "connected" means and where that signal
 * comes from (a single y-websocket socket vs. any of y-webrtc's signaling
 * sockets), so they own the wiring and call markConnected()/markDisconnected();
 * this class owns the timing, dedup, and reporting.
 *
 * Three different durations come out of a disconnected episode, and conflating
 * them makes all of them useless:
 *   - connect_ms      how long the *successful attempt* took (handshake latency)
 *   - offline_for_ms  how long the user was without a connection (the outage)
 *   - visible_for_ms  how much of the outage the user could see (VisibilityTracker)
 * A transport that reports each attempt via markConnecting() gets a true
 * connect_ms; one that can't (see WebRTCProvider) falls back to timing the whole
 * episode, which is the old, outage-inflated behaviour.
 *
 * Sentry only hears about outages the user could actually see. A hidden tab
 * runs its timers late (Chrome-family browsers batch them into wake-ups about a
 * minute apart), and y-websocket closes its own socket when no message has
 * arrived in 30s, a check that throttled timers fail on a quiet board. The
 * socket then reopens on the next wake-up, but the 3s grace timer from the same
 * batch fires first and reports a "60s outage" that nobody saw and that the
 * relay had nothing to do with. Those made up most of the 'WebSocket relay
 * unreachable' issue. So the grace mark still feeds PostHog its 'failed'
 * outcome (with visible_for_ms), but Sentry waits until the outage has been on
 * screen for roughly the grace period, and is skipped if it recovers first.
 */

import * as Sentry from '@sentry/browser';
import { v4 as uuidv4 } from 'uuid';
import { trackConnectionOutcome, type TransportLabel } from '@/infrastructure/analytics/PosthogFunctions';
import { VisibilityTracker } from '@/infrastructure/networking/VisibilityTracker';

export interface ConnectionMonitorConfig {
  /** Which transport this watches — tags Sentry + PostHog for breakdown. */
  transport: TransportLabel;
  /** How long unreachable before a stuck connection is worth flagging. */
  graceMs: number;
  /** Sentry message for the failure, e.g. 'WebSocket relay unreachable'. */
  sentryMessage: string;
  /** Static context (server URL, room name…) attached to the Sentry report. */
  context: Record<string, unknown>;
}

/**
 * Slack in the "did the user see it?" test. VisibilityTracker banks visible time
 * on a 1s ticker, so at the grace mark it can trail the true figure by up to one
 * tick. Without this a visible, on-time outage could miss its report by a tick.
 */
const VISIBLE_TOLERANCE_MS = 1_000;

/** Never recheck visibility more often than this, so a hidden tab can't spin. */
const MIN_RECHECK_MS = 1_000;

/** Why the last socket in this episode closed, as the transport saw it. */
export interface ConnectionCloseDetails {
  code?: number;
  reason?: string;
  wasClean?: boolean;
  /** Set when the client closed the socket itself, e.g. y-websocket's 30s message timeout. */
  closedByClient?: boolean;
}

/** Thrown-style error so the Sentry report carries a stack and an exception type. */
export class ConnectionStuckError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConnectionStuckError';
  }
}

export class ConnectionMonitor {
  private disconnectedSince: number | null = null;
  // The two reports a stuck episode can make are tracked apart: PostHog hears
  // at the grace mark regardless, Sentry only once the outage was on screen.
  private outcomeReported = false;
  private sentryReported = false;
  private stuckTimer: ReturnType<typeof setTimeout> | null = null;
  // How late the first grace timer of this episode fired. A big number here
  // means the page was not running on time (hidden tab, sleeping machine).
  private graceTimerLateByMs: number | null = null;
  // Sockets opened during this episode, and why the last one closed.
  private attemptsThisEpisode = 0;
  private lastClose: ConnectionCloseDetails | null = null;
  // Was the page hidden at any point while this episode was open?
  private hiddenDuringEpisode = false;
  // Correlates the two events a single disconnected episode can emit — the
  // 'failed' fired at the grace mark and the 'connected' fired if it later
  // recovers — so analytics can tell a hard failure (failed only) from a
  // slow-but-successful connect (failed + connected sharing this id). Minted
  // when an episode begins, cleared when it connects.
  private episodeId: string | null = null;
  // Distinguishes the first connection of this monitor's life from every
  // reconnect after it, so initial-connect health and mid-session resilience
  // can be read separately rather than blended into one rate.
  private hasEverConnected = false;
  // When the attempt that is currently in flight began. Restamped on every
  // retry, so it always refers to the most recent attempt — the one that will
  // succeed, if any. Null until a transport reports an attempt.
  private attemptStartedAt: number | null = null;
  // Owned here rather than per-transport so every transport reports it for free.
  private readonly visibility = new VisibilityTracker();

  // Breadcrumbs for the browser-level events that explain most drops, recorded
  // only while an episode is open so routine tab switching doesn't crowd out
  // the 100-breadcrumb buffer.
  private readonly onVisibilityChange = (): void => {
    if (this.disconnectedSince === null) return;
    if (document.visibilityState === 'hidden') this.hiddenDuringEpisode = true;
    this.breadcrumb(`page ${document.visibilityState}`);
  };
  private readonly onOnline = (): void => this.breadcrumb('browser online');
  private readonly onOffline = (): void => this.breadcrumb('browser offline');

  constructor(private readonly config: ConnectionMonitorConfig) {
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('online', this.onOnline);
    window.addEventListener('offline', this.onOffline);
    // Not connected yet at construction — arm the clock immediately so an
    // initial load that never reaches the server is caught like a later drop.
    this.markDisconnected();
  }

  /**
   * The transport's socket closed. Optional, like markConnecting(): it only
   * enriches the breadcrumb trail and the Sentry report with the close code,
   * which is what tells a relay that hung up apart from a client that gave up.
   */
  noteClosed(details: ConnectionCloseDetails): void {
    this.lastClose = details;
    this.breadcrumb('socket closed', { ...details });
  }

  /**
   * A fresh connection attempt is starting (a new socket is being opened).
   * Optional: transports that can't distinguish "attempting" from "down" simply
   * never call this, and connect_ms degrades to timing the whole episode.
   */
  markConnecting(): void {
    // An attempt only exists inside a disconnected episode. Arming here as well
    // keeps the state machine honest if a transport ever announces an attempt
    // without having announced the drop first — markDisconnected() is a no-op
    // when an episode is already running.
    this.markDisconnected();
    this.attemptStartedAt = Date.now();
    this.attemptsThisEpisode += 1;
  }

  markConnected(): void {
    // Only the disconnected→connected edge counts as one successful connection;
    // repeat "connected" signals (disconnectedSince already null) are ignored so
    // the analytics denominator stays one-per-episode, symmetric with failures.
    if (this.disconnectedSince === null) {
      this.attemptStartedAt = null;
      return;
    }
    const now = Date.now();
    // Time the attempt that actually succeeded, not the outage that preceded it.
    // This is the whole point: a laptop that slept for three days with the socket
    // down wakes, retries, and connects in ~300ms. Timing from the disconnected
    // edge would call that a three-day "connect latency" — it was three days of
    // absence plus a fast handshake, and only offlineForMs should say so.
    // Transports with no attempt signal fall back to the episode clock.
    const connectMs = now - (this.attemptStartedAt ?? this.disconnectedSince);
    const offlineForMs = now - this.disconnectedSince;
    const visibleForMs = this.visibility.stop();
    const episodeId = this.episodeId;
    // Read the type before flipping the flag: a slow initial connect is still
    // an 'initial' outcome even though this call is what makes future connects
    // count as reconnects.
    const episodeType = this.hasEverConnected ? 'reconnect' : 'initial';
    const wasReportedToSentry = this.sentryReported;
    const attempts = this.attemptsThisEpisode;
    this.disconnectedSince = null;
    this.attemptStartedAt = null;
    this.episodeId = null;
    this.outcomeReported = false;
    this.sentryReported = false;
    this.graceTimerLateByMs = null;
    this.attemptsThisEpisode = 0;
    this.lastClose = null;
    this.hiddenDuringEpisode = false;
    this.hasEverConnected = true;
    this.clearTimer();
    const connectedDetails = {
      transport: this.config.transport,
      episodeId: episodeId ?? undefined,
      episodeType,
      connectMs,
      offlineForMs,
      visibleForMs,
      attempts,
      reportedToSentry: wasReportedToSentry,
    };
    this.breadcrumb('connected', connectedDetails);
    // The other half of a Sentry report: when (and whether) the connection came
    // back. Only for episodes that were slow or reported, so a healthy connect
    // doesn't cost a log line. Searchable in Sentry Logs by episodeId.
    if (wasReportedToSentry || offlineForMs > this.config.graceMs) {
      Sentry.logger.info(`${this.config.sentryMessage}: recovered`, connectedDetails);
    }
    trackConnectionOutcome({
      transport: this.config.transport,
      outcome: 'connected',
      episodeId: episodeId ?? undefined,
      episodeType,
      connectMs,
      offlineForMs,
      visibleForMs,
    });
  }

  markDisconnected(): void {
    if (this.disconnectedSince !== null) return; // already counting down
    this.disconnectedSince = Date.now();
    // Any attempt from the previous episode is void; wait for a fresh one rather
    // than let a stale stamp inflate the next connect_ms.
    this.attemptStartedAt = null;
    this.episodeId = uuidv4();
    this.attemptsThisEpisode = 0;
    // lastClose is left alone: transports announce the close just before the
    // drop, so it belongs to the episode this call is opening.
    this.graceTimerLateByMs = null;
    this.hiddenDuringEpisode = document.visibilityState === 'hidden';
    this.visibility.start();
    this.breadcrumb('disconnected', { hasEverConnected: this.hasEverConnected });
    const armedAt = this.disconnectedSince;
    this.stuckTimer = setTimeout(() => {
      this.stuckTimer = null;
      this.graceTimerLateByMs = Date.now() - armedAt - this.config.graceMs;
      this.reportStuck();
    }, this.config.graceMs);
  }

  /**
   * True once we've been unreachable past the grace period. Lets the UI decide
   * whether to keep saying "connecting" or surface a real error.
   */
  isStuck(): boolean {
    return this.disconnectedSince !== null
      && Date.now() - this.disconnectedSince > this.config.graceMs;
  }

  destroy(): void {
    this.clearTimer();
    this.visibility.destroy();
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('online', this.onOnline);
    window.removeEventListener('offline', this.onOffline);
  }

  private clearTimer(): void {
    if (this.stuckTimer !== null) {
      clearTimeout(this.stuckTimer);
      this.stuckTimer = null;
    }
  }

  /**
   * Runs at the grace mark, and again on each visibility recheck after it.
   *
   * PostHog gets its 'failed' outcome once, at the grace mark, as before.
   * Sentry gets one report per stuck episode, and only once the outage has been
   * visible for about the grace period; until then this re-schedules itself.
   * Both reset on the next successful connect, so a flaky connection reports
   * each distinct outage rather than every retry.
   */
  private reportStuck(): void {
    if (this.disconnectedSince === null) return;
    const unreachableForMs = Date.now() - this.disconnectedSince;
    // read(), not stop(): the episode is still live and may yet recover.
    const visibleForMs = this.visibility.read();

    if (!this.outcomeReported) {
      this.outcomeReported = true;
      // Same episode also feeds the PostHog failure/total proportion. It carries
      // the episode id so a later recovery ('connected' with the same id) can be
      // distinguished from a connection that truly never came back.
      trackConnectionOutcome({
        transport: this.config.transport,
        outcome: 'failed',
        episodeId: this.episodeId ?? undefined,
        episodeType: this.hasEverConnected ? 'reconnect' : 'initial',
        unreachableForMs,
        visibleForMs,
      });
    }

    if (this.sentryReported) return;
    const seenFor = visibleForMs + VISIBLE_TOLERANCE_MS;
    if (seenFor < this.config.graceMs) {
      // Nobody has watched this outage for long enough yet. Look again once
      // they could have; in a hidden tab the browser defers this anyway, and a
      // reconnect in the meantime cancels it via markConnected().
      this.stuckTimer = setTimeout(() => {
        this.stuckTimer = null;
        this.reportStuck();
      }, Math.max(this.config.graceMs - seenFor, MIN_RECHECK_MS));
      return;
    }

    this.sentryReported = true;
    Sentry.captureException(new ConnectionStuckError(this.config.sentryMessage), {
      level: 'error',
      // Keep every report in one issue whatever the stack looks like.
      fingerprint: [this.config.sentryMessage],
      tags: {
        transport: this.config.transport,
        episode_id: this.episodeId ?? undefined,
        episode_type: this.hasEverConnected ? 'reconnect' : 'initial',
      },
      extra: {
        ...this.config.context,
        unreachableForMs,
        visibleForMs,
        graceTimerLateByMs: this.graceTimerLateByMs,
        hiddenDuringEpisode: this.hiddenDuringEpisode,
        visibilityState: document.visibilityState,
        online: navigator.onLine,
        attemptsThisEpisode: this.attemptsThisEpisode,
        lastClose: this.lastClose,
        msSincePageLoad: Math.round(performance.now()),
      },
    });
  }

  private breadcrumb(message: string, data?: Record<string, unknown>): void {
    Sentry.addBreadcrumb({
      category: `connection.${this.config.transport}`,
      message,
      level: 'info',
      data,
    });
  }
}
