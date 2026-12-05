#!/usr/bin/env node
// Post the outcome of a Claude run back to the Discord message that asked for it.
// Usage: node notify.mjs <channelId> <messageId> <pr|skip|error> [url] [reason]

import { createDiscord } from './discord.mjs';

const [channelId, messageId, outcome, url = '', reason = ''] = process.argv.slice(2);
if (!channelId || !messageId || !outcome) {
  console.error('usage: notify.mjs <channelId> <messageId> <pr|skip|error> [url] [reason]');
  process.exit(1);
}

const clip = (s) => (s.length > 300 ? `${s.slice(0, 297)}…` : s);
const text = {
  pr: `A fix is up for review: ${url}`,
  skip: `I couldn't turn this into a change on my own${reason ? ` (${clip(reason)})` : ''} — it's tracked at ${url} for a human to pick up.`,
  error: `Something went wrong while working on this. It's still tracked at ${url}.`,
}[outcome];
if (!text) {
  console.error(`unknown outcome: ${outcome}`);
  process.exit(1);
}

await createDiscord(process.env.DISCORD_BOT_TOKEN).reply(channelId, messageId, text);
console.log(`notified ${channelId}/${messageId}: ${outcome}`);
