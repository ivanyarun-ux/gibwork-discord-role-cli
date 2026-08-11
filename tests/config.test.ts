import { describe, expect, it } from 'vitest';
import { ConfigurationError, parseCommand, usage, VERSION } from '../src/config.js';

const GUILD_ID = '11111111111111111';
const MESSAGE_ID = '22222222222222222';
const ROLE_ID = '33333333333333333';
const CHANNEL_ID = '44444444444444444';

function validEnvironment(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    DISCORD_TOKEN: 'test-token',
    DISCORD_GUILD_ID: GUILD_ID,
    DISCORD_MESSAGE_ID: MESSAGE_ID,
    DISCORD_ROLE_ID: ROLE_ID,
    DISCORD_ACTION: 'ADD',
    ...overrides,
  };
}

describe('parseCommand', () => {
  it('returns help and version without requiring runtime configuration', () => {
    expect(parseCommand(['--help'], {})).toEqual({ kind: 'help' });
    expect(parseCommand(['--version'], {})).toEqual({ kind: 'version' });
  });

  it('uses environment values and safe defaults', () => {
    expect(parseCommand([], validEnvironment())).toEqual({
      kind: 'run',
      config: {
        token: 'test-token',
        guildId: GUILD_ID,
        messageId: MESSAGE_ID,
        roleId: ROLE_ID,
        action: 'ADD',
        source: 'auto',
        dryRun: false,
        includeBots: false,
      },
    });
  });

  it('lets CLI values override environment values and normalizes action and source', () => {
    const result = parseCommand(
      [
        '--guild-id',
        GUILD_ID,
        '--message-id',
        MESSAGE_ID,
        '--role-id',
        ROLE_ID,
        '--channel-id',
        CHANNEL_ID,
        '--action',
        'remove',
        '--source',
        'POLL',
        '--dry-run',
        '--include-bots',
      ],
      validEnvironment({
        DISCORD_GUILD_ID: '55555555555555555',
        DISCORD_ACTION: 'ADD',
        DISCORD_SOURCE: 'reactions',
      }),
    );

    expect(result).toEqual({
      kind: 'run',
      config: {
        token: 'test-token',
        guildId: GUILD_ID,
        messageId: MESSAGE_ID,
        roleId: ROLE_ID,
        channelId: CHANNEL_ID,
        action: 'REMOVE',
        source: 'poll',
        dryRun: true,
        includeBots: true,
      },
    });
  });

  it.each([
    [{ DISCORD_TOKEN: undefined }, 'DISCORD_TOKEN is required.'],
    [{ DISCORD_GUILD_ID: '123' }, '--guild-id must be a Discord snowflake'],
    [{ DISCORD_ACTION: 'UPDATE' }, '--action must be ADD or REMOVE.'],
    [{ DISCORD_SOURCE: 'emoji' }, '--source must be auto, reactions, or poll.'],
  ] satisfies readonly [NodeJS.ProcessEnv, string][])('rejects invalid configuration %#', (overrides, message) => {
    expect(() => parseCommand([], validEnvironment(overrides))).toThrowError(message);
  });

  it('throws the exported configuration error type for a missing token', () => {
    expect(() => parseCommand([], validEnvironment({ DISCORD_TOKEN: '   ' }))).toThrow(ConfigurationError);
  });
});

describe('usage', () => {
  it('documents the version and keeps the token out of CLI arguments', () => {
    expect(VERSION).toBe('1.0.0');
    expect(usage()).toContain('DISCORD_TOKEN');
    expect(usage()).not.toContain('--token');
  });
});
