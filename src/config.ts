import { parseArgs } from 'node:util';
import type { ParticipantSourceMode, RoleAction, RunConfig } from './model.js';

export const VERSION = '1.0.0';

const SNOWFLAKE_PATTERN = /^\d{17,20}$/u;

export class ConfigurationError extends Error {}

export type ParsedCommand =
  | { kind: 'help' }
  | { kind: 'version' }
  | { kind: 'run'; config: RunConfig };

function requiredValue(value: string | undefined, name: string): string {
  if (value === undefined || value.trim() === '') {
    throw new ConfigurationError(`${name} is required.`);
  }
  return value.trim();
}

function snowflake(value: string | undefined, name: string): string {
  const resolved = requiredValue(value, name);
  if (!SNOWFLAKE_PATTERN.test(resolved)) {
    throw new ConfigurationError(`${name} must be a Discord snowflake containing 17 to 20 digits.`);
  }
  return resolved;
}

function optionalSnowflake(value: string | undefined, name: string): string | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }
  return snowflake(value, name);
}

function roleAction(value: string | undefined): RoleAction {
  const resolved = requiredValue(value, '--action or DISCORD_ACTION').toUpperCase();
  if (resolved !== 'ADD' && resolved !== 'REMOVE') {
    throw new ConfigurationError('--action must be ADD or REMOVE.');
  }
  return resolved;
}

function sourceMode(value: string | undefined): ParticipantSourceMode {
  const resolved = (value ?? 'auto').toLowerCase();
  if (resolved !== 'auto' && resolved !== 'reactions' && resolved !== 'poll') {
    throw new ConfigurationError('--source must be auto, reactions, or poll.');
  }
  return resolved;
}

export function parseCommand(args: readonly string[], environment: NodeJS.ProcessEnv): ParsedCommand {
  const { values } = parseArgs({
    args: [...args],
    allowPositionals: false,
    strict: true,
    options: {
      'guild-id': { type: 'string' },
      'message-id': { type: 'string' },
      'role-id': { type: 'string' },
      'channel-id': { type: 'string' },
      action: { type: 'string' },
      source: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      'include-bots': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'v', default: false },
    },
  });

  if (values.help === true) {
    return { kind: 'help' };
  }
  if (values.version === true) {
    return { kind: 'version' };
  }

  const channelId = optionalSnowflake(values['channel-id'] ?? environment.DISCORD_CHANNEL_ID, '--channel-id');
  const configBase = {
    token: requiredValue(environment.DISCORD_TOKEN, 'DISCORD_TOKEN'),
    guildId: snowflake(values['guild-id'] ?? environment.DISCORD_GUILD_ID, '--guild-id'),
    messageId: snowflake(values['message-id'] ?? environment.DISCORD_MESSAGE_ID, '--message-id'),
    roleId: snowflake(values['role-id'] ?? environment.DISCORD_ROLE_ID, '--role-id'),
    action: roleAction(values.action ?? environment.DISCORD_ACTION),
    source: sourceMode(values.source ?? environment.DISCORD_SOURCE),
    dryRun: values['dry-run'] === true,
    includeBots: values['include-bots'] === true,
  } satisfies Omit<RunConfig, 'channelId'>;

  return channelId === undefined
    ? { kind: 'run', config: configBase }
    : { kind: 'run', config: { ...configBase, channelId } };
}

export function usage(): string {
  return `discord-role-cli

Add or remove one Discord role from users who reacted to a message or voted in a native poll.

Usage:
  discord-role-cli --guild-id ID --message-id ID --role-id ID --action ADD|REMOVE [options]

Options:
  --channel-id ID       Direct message channel (recommended; required for archived threads)
  --source MODE         auto (default), reactions, or poll
  --dry-run             Show planned changes without modifying roles
  --include-bots        Include bot accounts (bots are skipped by default)
  -h, --help            Show this help
  -v, --version         Show the version

Environment:
  DISCORD_TOKEN         Required bot token; never pass the token as a CLI argument
  DISCORD_GUILD_ID      Fallback for --guild-id
  DISCORD_MESSAGE_ID    Fallback for --message-id
  DISCORD_ROLE_ID       Fallback for --role-id
  DISCORD_ACTION        Fallback for --action
  DISCORD_CHANNEL_ID    Optional fallback for --channel-id
  DISCORD_SOURCE        Optional fallback for --source
`;
}
