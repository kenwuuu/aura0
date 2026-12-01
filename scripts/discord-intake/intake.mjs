#!/usr/bin/env node
// Discord → GitHub intake. Polls the #bugs and #features channels, files one
// GitHub issue per new message, marks the message with FILED_EMOJI (that
// reaction is the only state — no database), and writes the filed issues to
// $GITHUB_OUTPUT as `filed=<json>` so the workflow can fan out one Claude job each.
//
// Text channels and forum channels are both supported. For a forum, each new
// post (thread) is one request, read from its starter message.
//
// Env:
//   DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, DISCORD_BUGS_CHANNEL_ID, DISCORD_FEATURES_CHANNEL_ID
//   GITHUB_TOKEN, GITHUB_REPOSITORY
//   MAX_PER_RUN (5), MAX_PER_AUTHOR_PER_DAY (3), MAX_AGE_HOURS (48), DRY_RUN ("1" = log only)

import { appendFileSync } from 'node:fs';
import { createDiscord, CHANNEL_TYPE_FORUM } from './discord.mjs';
import { FILED_EMOJI, applyCaps, buildIssue, shouldFile } from './lib.mjs';

const env = process.env;
const num = (v, d) => (v && !Number.isNaN(Number(v)) ? Number(v) : d);
const cfg = {
  guildId: required('DISCORD_GUILD_ID'),
  channels: [
    { id: env.DISCORD_BUGS_CHANNEL_ID, kind: 'bug' },
    { id: env.DISCORD_FEATURES_CHANNEL_ID, kind: 'feature' },
  ].filter((c) => c.id),
  repo: required('GITHUB_REPOSITORY'),
  ghToken: required('GITHUB_TOKEN'),
  maxPerRun: num(env.MAX_PER_RUN, 5),
  maxPerAuthorPerDay: num(env.MAX_PER_AUTHOR_PER_DAY, 3),
  maxAgeHours: num(env.MAX_AGE_HOURS, 48),
  dryRun: env.DRY_RUN === '1',
};
if (!cfg.channels.length) fail('Set DISCORD_BUGS_CHANNEL_ID and/or DISCORD_FEATURES_CHANNEL_ID');

const discord = createDiscord(env.DISCORD_BOT_TOKEN);
const now = new Date();

async function gh(method, path, body) {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${cfg.ghToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`GitHub ${method} ${path} → ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

/** Discord-filed issues per author in the last 24h, from the hidden markers in issue bodies. */
async function recentAuthorCounts() {
  const since = new Date(now.getTime() - 24 * 3600_000).toISOString().slice(0, 19);
  const q = encodeURIComponent(`repo:${cfg.repo} is:issue label:discord created:>=${since}`);
  const { items = [] } = await gh('GET', `/search/issues?q=${q}&per_page=100`);
  const counts = new Map();
  for (const it of items) {
    const m = /<!-- discord-author:(\d+) -->/.exec(it.body ?? '');
    if (m) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
  }
  return counts;
}

/** Every candidate message in one configured channel: {msg, kind, channelId, threadName}. */
async function collect({ id, kind }) {
  const channel = await discord.getChannel(id);
  if (channel.type === CHANNEL_TYPE_FORUM) {
    const { threads = [] } = await discord.getActiveThreads(cfg.guildId);
    const posts = threads.filter((t) => t.parent_id === id);
    const out = [];
    for (const t of posts) {
      // A forum post's starter message shares the thread's id.
      const msg = await discord.getMessage(t.id, t.id).catch(() => null);
      if (msg) out.push({ msg, kind, channelId: t.id, threadName: t.name });
    }
    return out;
  }
  const messages = await discord.getMessages(id, 50);
  return messages.map((msg) => ({ msg, kind, channelId: id, threadName: null }));
}

async function main() {
  const candidates = [];
  for (const ch of cfg.channels) {
    for (const c of await collect(ch)) {
      const verdict = shouldFile(c.msg, { now, maxAgeHours: cfg.maxAgeHours });
      if (verdict.ok) candidates.push(c);
    }
  }
  candidates.sort((a, b) => new Date(a.msg.timestamp) - new Date(b.msg.timestamp)); // oldest first

  const { accepted, deferred } = applyCaps(candidates, {
    maxPerRun: cfg.maxPerRun,
    maxPerAuthorPerDay: cfg.maxPerAuthorPerDay,
    authorCounts: await recentAuthorCounts(),
  });
  console.log(`candidates=${candidates.length} filing=${accepted.length} deferred=${deferred.length}`);

  const filed = [];
  for (const c of accepted) {
    const issue = buildIssue({ ...c, guildId: cfg.guildId });
    if (cfg.dryRun) {
      console.log(`[dry-run] would file: ${issue.title}`);
      continue;
    }
    const created = await gh('POST', `/repos/${cfg.repo}/issues`, issue);
    // Mark first, reply second: the reaction is what stops a re-file next run.
    await discord.react(c.channelId, c.msg.id, FILED_EMOJI);
    await discord
      .reply(c.channelId, c.msg.id, `Thanks! Logged as ${created.html_url} — working on a fix now. I'll post back here when it's ready for review.`)
      .catch((e) => console.warn(`reply failed (issue still filed): ${e.message}`));
    console.log(`filed #${created.number}: ${issue.title}`);
    filed.push({ issue: created.number, channel: c.channelId, message: c.msg.id });
  }

  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `filed=${JSON.stringify(filed)}\n`);
}

function required(name) {
  if (!env[name]) fail(`${name} is not set`);
  return env[name];
}
function fail(msg) {
  console.error(`::error::${msg}`);
  process.exit(1);
}

main().catch((e) => fail(e.stack || e.message));
