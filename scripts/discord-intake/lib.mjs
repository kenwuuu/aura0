// Pure helpers for the Discord → GitHub intake. No I/O here, so it can be
// unit-tested with `node --test` and no network.

/** Emoji the bot leaves on a message once it has been filed. Doubles as state. */
export const FILED_EMOJI = '📝';

/** Discord message types we treat as a request (DEFAULT, REPLY). */
const USER_MESSAGE_TYPES = new Set([0, 19]);

export const MIN_CONTENT_LENGTH = 20;

/**
 * Should this message become an issue?
 * @param {object} msg Discord message object
 * @param {{ now: Date, maxAgeHours: number }} opts
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function shouldFile(msg, { now, maxAgeHours }) {
  if (!msg || !msg.author) return { ok: false, reason: 'no-author' };
  if (msg.author.bot || msg.webhook_id) return { ok: false, reason: 'bot' };
  if (!USER_MESSAGE_TYPES.has(msg.type)) return { ok: false, reason: 'system-message' };
  if (alreadyFiled(msg)) return { ok: false, reason: 'already-filed' };

  const ageMs = now.getTime() - new Date(msg.timestamp).getTime();
  if (ageMs > maxAgeHours * 3600_000) return { ok: false, reason: 'too-old' };

  const text = (msg.content ?? '').trim();
  const hasImage = (msg.attachments ?? []).some((a) => (a.content_type ?? '').startsWith('image/'));
  if (text.length < MIN_CONTENT_LENGTH && !(hasImage && text.length > 0)) {
    return { ok: false, reason: 'too-short' };
  }
  return { ok: true };
}

export function alreadyFiled(msg) {
  return (msg.reactions ?? []).some((r) => r.me && r.emoji?.name === FILED_EMOJI);
}

/** Neutralise text so it can't ping GitHub users, close issues, or break out of our fence. */
export function sanitize(text) {
  return (text ?? '')
    .replace(/@/g, '@​') // no @mentions (incl. @claude) on GitHub
    .replace(/~~~/g, '~​~~')
    .replace(/<!--/g, '<​!--');
}

/** A one-line issue title: forum thread name if there is one, else the first line of the message. */
export function titleFrom({ threadName, content, kind }) {
  const prefix = kind === 'bug' ? 'Bug' : 'Feature';
  const raw = (threadName || (content ?? '').split('\n').find((l) => l.trim()) || 'Request from Discord').trim();
  const oneLine = raw.replace(/\s+/g, ' ').replace(/@/g, '@​');
  const clipped = oneLine.length > 80 ? `${oneLine.slice(0, 77).trimEnd()}…` : oneLine;
  return `[Discord ${prefix}] ${clipped}`;
}

export function messageUrl(guildId, channelId, messageId) {
  return `https://discord.com/channels/${guildId}/${channelId}/${messageId}`;
}

/**
 * Build the GitHub issue for a Discord message.
 * The hidden markers let later jobs find the source message and count per-author volume.
 */
export function buildIssue({ msg, kind, guildId, channelId, threadName }) {
  const author = msg.author.global_name || msg.author.username;
  const lines = [
    `Reported in Discord by **${sanitize(author)}** — [original message](${messageUrl(guildId, channelId, msg.id)})`,
    '',
    threadName ? `**${sanitize(threadName)}**\n` : '',
    '~~~text',
    sanitize(msg.content),
    '~~~',
  ];
  const images = (msg.attachments ?? []).filter((a) => (a.content_type ?? '').startsWith('image/'));
  const others = (msg.attachments ?? []).filter((a) => !(a.content_type ?? '').startsWith('image/'));
  if (images.length) {
    lines.push('', '**Screenshots**', '', ...images.map((a) => `![${sanitize(a.filename)}](${a.url})`));
  }
  if (others.length) {
    lines.push('', '**Attachments**', '', ...others.map((a) => `- [${sanitize(a.filename)}](${a.url})`));
  }
  lines.push(
    '',
    '---',
    '_Filed automatically by the Discord intake workflow. Claude will attempt a PR into `staging`; a human reviews before anything merges._',
    `<!-- discord-msg:${channelId}/${msg.id} -->`,
    `<!-- discord-author:${msg.author.id} -->`,
  );
  return {
    title: titleFrom({ threadName, content: msg.content, kind }),
    body: lines.filter((l, i) => !(l === '' && lines[i - 1] === '')).join('\n'),
    labels: ['discord', kind === 'bug' ? 'bug' : 'enhancement'],
  };
}

/** Apply the per-run and per-author caps. `authorCounts` is filed-in-last-24h per author id. */
export function applyCaps(candidates, { maxPerRun, maxPerAuthorPerDay, authorCounts }) {
  const counts = new Map(authorCounts);
  const accepted = [];
  const deferred = [];
  for (const c of candidates) {
    const n = counts.get(c.msg.author.id) ?? 0;
    if (accepted.length >= maxPerRun || n >= maxPerAuthorPerDay) {
      deferred.push(c);
      continue;
    }
    counts.set(c.msg.author.id, n + 1);
    accepted.push(c);
  }
  return { accepted, deferred };
}

/** Changed paths an automated PR may touch. Everything else (CI, deps, infra) is refused. */
export const ALLOWED_PATH_PREFIXES = ['src/', 'tests/', 'public/', 'docs/'];
export const ALLOWED_EXACT_PATHS = ['index.html', 'README.md'];

export function disallowedPaths(paths) {
  return paths.filter(
    (p) => p && !ALLOWED_EXACT_PATHS.includes(p) && !ALLOWED_PATH_PREFIXES.some((pre) => p.startsWith(pre)),
  );
}
