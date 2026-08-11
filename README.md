# Discord Reaction & Poll Role CLI

A one-shot TypeScript CLI that adds or removes one Discord role for users who interacted with a specific message.

It supports both classic message reactions and Discord native polls, handles paginated voter lists, deduplicates users, skips bot accounts by default, and can preview every change with a dry run before touching server roles.

Built for the [Gibwork Discord role CLI task](https://app.gib.work/tasks/eb27b396-5766-4a8f-ab60-5a41a2cc3e0b).

## What it does

Each invocation performs one finite run and then exits:

1. Read and validate the Discord IDs and bot token.
2. Locate the target message directly by channel ID or through guild message search.
3. Collect every qualifying reaction user or native poll voter.
4. Deduplicate users across reaction types, emojis, pages, or poll answers.
5. Check each user's current guild membership and role state.
6. Add or remove only the requested role when a change is needed.
7. Print per-user outcomes and a final summary.

This is not a persistent Discord bot. It does not listen for future reactions or poll votes after the command exits.

### Participant sources

- `auto` - uses native poll voters when the message contains a readable poll; otherwise it uses reactions.
- `reactions` - collects users from every reaction on the message, including both normal and Burst/Super reactions.
- `poll` - collects voters from every answer in a Discord native poll.

Users are deduplicated before role processing. Poll voters who selected multiple answers and users who used multiple reaction types are changed at most once per run. Bot accounts are skipped unless `--include-bots` is explicitly supplied.

## Requirements

- Node.js `22.12.0` or newer
- A Discord application with a bot user
- Permission to install the bot in the target server
- The target server, message, role, and preferably channel IDs

## Discord setup

### 1. Create the bot

1. Open the [Discord Developer Portal](https://discord.com/developers/applications).
2. Select **New Application**, enter a name, and create it.
3. Open **Bot** and create the bot user if Discord has not already done so.
4. Generate or reset the bot token and save it privately.

Never paste the token into source code, GitHub, an issue, a pull request, a screenshot, or a demo video.

### 2. Enable native poll access

On **Bot > Privileged Gateway Intents**, enable **Message Content Intent** and save the change. Discord can omit native poll data from message responses when this intent is disabled.

### 3. Install the bot with minimum permissions

Use **OAuth2 > URL Generator**, select the `bot` scope, and grant:

- **View Channels**
- **Read Message History**
- **Manage Roles**

Administrator permission is not required or recommended.

After installing the bot, move its highest server role above the role that this CLI will add or remove. Discord does not allow a bot to grant or manage roles at or above the bot's highest role. Channel permission overrides must also allow the bot to view the target message and read its history.

### 4. Copy Discord IDs

Enable **Developer Mode** in Discord under **User Settings > Advanced**. Then copy:

- the server ID;
- the message ID;
- the role ID;
- the channel ID, which is strongly recommended.

Keep Discord snowflakes as strings. They are larger than JavaScript's safe integer range.

## Install and build

```bash
cd gibwork-discord-role-cli
npm ci
npm run build
```

The compiled CLI is written to `dist/cli.js`.

## Configuration

Copy the example file and replace only the placeholder values:

```bash
cp .env.example .env
```

PowerShell equivalent:

```powershell
Copy-Item .env.example .env
```

```dotenv
DISCORD_TOKEN=replace_with_your_bot_token
DISCORD_GUILD_ID=123456789012345678
DISCORD_MESSAGE_ID=123456789012345678
DISCORD_ROLE_ID=123456789012345678
DISCORD_ACTION=ADD
DISCORD_CHANNEL_ID=123456789012345678
DISCORD_SOURCE=auto
```

| Variable | Required | Purpose |
| --- | --- | --- |
| `DISCORD_TOKEN` | Yes | Discord bot token. It is accepted only through the environment. |
| `DISCORD_GUILD_ID` | Yes, unless a flag is used | Target server ID. |
| `DISCORD_MESSAGE_ID` | Yes, unless a flag is used | Target reaction or native poll message ID. |
| `DISCORD_ROLE_ID` | Yes, unless a flag is used | Role to add or remove. |
| `DISCORD_ACTION` | Yes, unless a flag is used | `ADD` or `REMOVE`. |
| `DISCORD_CHANNEL_ID` | Recommended | Direct target channel; required for archived-thread messages. |
| `DISCORD_SOURCE` | No | `auto`, `reactions`, or `poll`; defaults to `auto`. |

The repository ignores `.env` and other local environment files. That is a safety net, not a substitute for checking staged changes before every commit.

## Usage

Show built-in help:

```bash
node --env-file=.env dist/cli.js --help
```

### Recommended first run: direct channel and dry run

```bash
node --env-file=.env dist/cli.js \
  --guild-id 123456789012345678 \
  --channel-id 123456789012345678 \
  --message-id 123456789012345678 \
  --role-id 123456789012345678 \
  --action ADD \
  --source auto \
  --dry-run
```

Review the planned changes, then remove `--dry-run` to apply them:

```bash
node --env-file=.env dist/cli.js \
  --guild-id 123456789012345678 \
  --channel-id 123456789012345678 \
  --message-id 123456789012345678 \
  --role-id 123456789012345678 \
  --action ADD \
  --source auto
```

Remove the same role from the same participant set:

```bash
node --env-file=.env dist/cli.js \
  --guild-id 123456789012345678 \
  --channel-id 123456789012345678 \
  --message-id 123456789012345678 \
  --role-id 123456789012345678 \
  --action REMOVE \
  --source auto
```

Force reaction or native poll handling when needed:

```bash
node --env-file=.env dist/cli.js --source reactions --dry-run
node --env-file=.env dist/cli.js --source poll --dry-run
```

Use only the values already stored in `.env`:

```bash
node --env-file=.env dist/cli.js --dry-run
```

CLI flags override the corresponding environment values. The token intentionally has no CLI flag so that it is less likely to leak through shell history or process listings.

### Options

| Option | Description |
| --- | --- |
| `--guild-id ID` | Target Discord server. |
| `--channel-id ID` | Direct message channel; recommended and required for archived threads. |
| `--message-id ID` | Target message. |
| `--role-id ID` | Role to add or remove. |
| `--action ADD\|REMOVE` | Requested role operation. |
| `--source auto\|reactions\|poll` | Participant source; defaults to `auto`. |
| `--dry-run` | Print planned changes without modifying roles. |
| `--include-bots` | Include bot accounts; bots are skipped by default. |
| `--help`, `-h` | Show help. |
| `--version`, `-v` | Show the version. |

## Idempotency and failure handling

Before changing a member, the CLI checks the member's current role IDs:

- `ADD` is unchanged when the member already has the role.
- `REMOVE` is unchanged when the role is already absent.
- A second identical run therefore keeps the same final server state.
- No role other than the configured target role is modified.

Users who are no longer in the server are reported separately. A failure for one member is logged without discarding the outcomes already produced for other members. Discord requests are paginated and routed through the Discord REST client so that API rate limits can be respected.

A run is not a database transaction: some members may already have been updated if a later request fails. Correct the permission or network problem and rerun the same command; the idempotent checks safely continue from the current state.

## Message lookup and known limits

Providing `--channel-id` is the fastest and most deterministic path.

When no channel ID is supplied, the CLI first uses Discord guild message search around the exact message snowflake. Search is limited to content the bot is permitted to see and depends on Discord's search index. The index may be temporarily unavailable, in which case lookup uses bounded retries. If indexed search fails or finds nothing, the CLI scans accessible guild text channels and active threads as a fallback.

Important limits:

- The fallback scan does not enumerate archived threads, so a channel ID is required for messages inside them.
- Private or otherwise inaccessible channels cannot be searched.
- Missing `View Channels` or `Read Message History` permission prevents discovery.
- Supplying the wrong guild ID cannot be compensated for by message search.
- Use a direct channel ID on large servers to avoid unnecessary search requests.
- An open native poll is processed as a point-in-time voter snapshot; later votes are not applied automatically.

## Security notes

- Start with `--dry-run` in a dedicated test server.
- Give the bot only the permissions listed above.
- Restrict each run to an explicit guild, message, and role.
- Never commit `.env`; verify `git diff --cached` before publishing.
- Logs redact the configured token, but they may contain Discord user labels and IDs. Review logs before sharing them.
- If a token appears in a commit, screenshot, terminal recording, or chat, reset it immediately in the Developer Portal.
- Do not run the CLI against a server without the server owner's authorization.

## Verification

Run the complete local quality suite:

```bash
npm run check
```

Or run each stage separately:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

**Recorded result (2026-08-11):** `npm run check` passed: ESLint, strict TypeScript checking, 8 test files with 42 passing tests, and the production build.

The same date, a live integration check passed in a dedicated Discord test server using only **Manage Roles**, **View Channels**, and **Read Message History**:

- `reactions`: one real reactor was found; dry-run planned one change; `ADD` changed one member; repeated `ADD` was unchanged; `REMOVE` changed one member; repeated `REMOVE` was unchanged.
- `poll`: one real native-poll voter was found; the same dry-run, `ADD`, repeated `ADD`, `REMOVE`, and repeated `REMOVE` sequence passed. The expected point-in-time warning was shown because the poll was still open.
- The first live login exposed a readiness race that mocked tests had not revealed. The CLI now waits for the Discord client to become ready, with regression coverage for immediate readiness, delayed readiness, and timeout.

Unit tests cover generic 205-item pagination, Discord reaction/poll adapter mapping, duplicate users, idempotent role operations, missing members, permission errors, and partial failures. The live integration used one participant, so 100+ user reaction/poll endpoints and HTTP 429 rate-limit behavior were not reproduced against Discord; these remain explicit verification limits.

## Live Discord proof

![Dedicated Discord test server with a reaction and native poll](docs/discord-live-demo.png)

This clean overview shows the dedicated test server, the reaction used by the CLI, and the native poll with one recorded vote. The screenshot was taken after the final cleanup run, so the temporary `Participant` role had already been removed; the full `ADD` and `REMOVE` evidence is preserved in the demo video below.

## Demo video

[![Discord role CLI demo thumbnail](docs/demo-thumbnail.png)](docs/demo-video.mp4)

The repository includes a [38-second MP4 evidence summary](docs/demo-video.mp4) with the cropped private test server, the visible `Participant` role, and the verified reaction/poll run summaries. It is an edited evidence summary rather than an uncut screen recording. The video excludes the token, `.env`, wallet data, authentication prompts, private messages, and unrelated server content.

## Demo video checklist

The task demonstration should show:

- [ ] the bot's Message Content intent, without exposing the token;
- [ ] minimum Discord permissions and the bot role above the target role;
- [ ] a classic reaction message with normal and Burst/Super reaction users;
- [ ] a Discord native poll with voters;
- [ ] a dry run and its summary;
- [ ] a live `ADD` run and the role visible on affected members;
- [ ] a repeated `ADD` showing unchanged/idempotent behavior;
- [ ] a live `REMOVE` run followed by a repeated `REMOVE`;
- [ ] pagination and automated test evidence where a small demo server cannot supply 100+ users;
- [ ] final logs and test commands, with all secrets and unrelated private server content hidden.

Do not show the real `.env` file, bot token, personal messages, recovery codes, wallet data, or authentication prompts in the recording.

## AI-assisted development disclosure

AI-assisted coding, documentation drafting, and critical review were used during development of this repository. The assistance is disclosed explicitly for the Gibwork task. AI-generated suggestions are not treated as proof of correctness: the final code, tests, Discord permissions, live behavior, and demo evidence must be independently reviewed before submission.

## License

[MIT](LICENSE)
