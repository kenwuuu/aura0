// Minimal Discord REST client (no gateway, no dependencies). Retries on 429.

const API = 'https://discord.com/api/v10';

export function createDiscord(token, { fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (!token) throw new Error('DISCORD_BOT_TOKEN is not set');

  async function call(method, path, body) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const res = await fetchImpl(`${API}${path}`, {
        method,
        headers: {
          Authorization: `Bot ${token}`,
          'User-Agent': 'DiscordBot (https://github.com/kenwuuu/aura0, 1.0)',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.status === 429) {
        const data = await res.json().catch(() => ({}));
        await sleep(Math.ceil((data.retry_after ?? 1) * 1000));
        continue;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Discord ${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
      }
      return res.status === 204 ? null : res.json();
    }
    throw new Error(`Discord ${method} ${path} → still rate-limited after 5 attempts`);
  }

  return {
    getChannel: (id) => call('GET', `/channels/${id}`),
    getMessages: (id, limit = 50) => call('GET', `/channels/${id}/messages?limit=${limit}`),
    getMessage: (channelId, messageId) => call('GET', `/channels/${channelId}/messages/${messageId}`),
    getActiveThreads: (guildId) => call('GET', `/guilds/${guildId}/threads/active`),
    react: (channelId, messageId, emoji) =>
      call('PUT', `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`),
    reply: (channelId, messageId, content) =>
      call('POST', `/channels/${channelId}/messages`, {
        content,
        message_reference: { message_id: messageId, fail_if_not_exists: false },
        allowed_mentions: { parse: [] },
      }),
  };
}

export const CHANNEL_TYPE_FORUM = 15;
