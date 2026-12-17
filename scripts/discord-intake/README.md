# Discord intake → PR

Every new message in the Discord **#bugs** and **#features** channels becomes a
GitHub issue. Claude then attempts a PR into `staging` for that issue, and the bot
replies in Discord with the PR link, or explains why there's no PR. A human reviews
every PR. Nothing here merges.

Runs entirely in GitHub Actions (`.github/workflows/discord-intake.yml`) on a
10-minute schedule. There is no bot process to host, and nothing new runs on
the droplet.

```
Discord message ─(poll every 10 min)→ issue #N (label: discord, bug|enhancement)
   ↳ 📝 reaction + "Logged as #N" reply
   ↳ Claude edits files → guard → branch discord/issue-N → PR into staging
   ↳ reply: "A fix is up for review: <PR>"  or  "tracked at #N" (+ needs-human label)
```

## One-time setup

1. **Create the bot.** At <https://discord.com/developers/applications>, choose *New Application*, then *Bot*:
   - *Reset Token* → copy it.
   - Turn on **Message Content Intent** (Privileged Gateway Intents). Without it,
     the bot sees empty messages.
2. **Invite it** (*OAuth2 → URL Generator*, scope `bot`) with these permissions: View Channels,
   Read Message History, Send Messages, Send Messages in Threads, Add Reactions.
   Make sure it can see both channels.
3. **Get the IDs.** In Discord, open *Settings → Advanced → Developer Mode*, then right-click
   the server or a channel → *Copy ID*.
4. **Configure the repo:**
   ```bash
   gh secret set DISCORD_BOT_TOKEN --repo kenwuuu/aura0
   gh variable set DISCORD_GUILD_ID --repo kenwuuu/aura0 --body <server id>
   gh variable set DISCORD_BUGS_CHANNEL_ID --repo kenwuuu/aura0 --body <#bugs id>
   gh variable set DISCORD_FEATURES_CHANNEL_ID --repo kenwuuu/aura0 --body <#features id>
   ```
   The workflow does nothing until `DISCORD_GUILD_ID` is set, so it's safe to merge first.
   `CLAUDE_CODE_OAUTH_TOKEN` and `PROMOTE_PAT` already exist. The PAT opens the PR,
   because a PR opened with `GITHUB_TOKEN` doesn't trigger CI.
5. **Dry run:** *Actions → Discord intake → PR → Run workflow* with **dry_run** ticked.
   The log lists what it would file without filing anything.

Optional variables: `DISCORD_MAX_PER_RUN` (default 5) and `DISCORD_MAX_PER_AUTHOR_PER_DAY`
(default 3). Messages over the cap stay unmarked and are picked up next run, until they
are 48 h old.

Both text channels and forum channels work. In a forum, each new post is one request.

## What gets filed

A message is filed if it's from a person (not a bot), it's a normal message or a reply,
it's under 48 h old, it doesn't already carry the bot's 📝, and it has at least 20 characters
(or a screenshot with a caption). The 📝 reaction is the only state. Remove it to
make the bot file that message again.

## Safety model

The request is a public Discord message, so the workflow treats it as hostile:

- **Claude can only edit files.** It gets Read/Edit/Write/Glob/Grep and `npx tsc --noEmit`.
  It has no git, gh, network or test runner, so it can't run anything it wrote. It also
  can't edit `.github/`, `.git/` or `node_modules/`.
- **No write token on disk.** The checkout uses `persist-credentials: false`.
- **Path guard.** A PR may only touch `src/`, `tests/`, `public/`, `docs/`, `index.html` and
  `README.md`. Anything else (CI, `package.json`, infra, the intake scripts) is refused.
  The guard runs from a copy of these scripts taken before Claude starts, so Claude
  can't edit the guard either.
- **Caps** per run and per author limit spam and Claude usage.

What's still on you, in review: the PR's code runs in CI like any contributor's,
and the unit and e2e jobs execute it. Read each diff before you approve it, and keep
`staging` auto-merge off for `discord` PRs.

## Tests

```bash
node --test --test-concurrency=1 scripts/discord-intake/lib.test.mjs
```
