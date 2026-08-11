import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCli, waitForDiscordClientReady } from '../src/cli.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('runCli command outcomes', () => {
  it('returns success for help without connecting to Discord', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await expect(runCli(['--help'], {})).resolves.toBe(0);
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('discord-role-cli'));
  });

  it('returns configuration exit code 2 and redacts a supplied secret', async () => {
    const errorOutput = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const token = 'very-secret-test-token';

    await expect(runCli([], { DISCORD_TOKEN: token })).resolves.toBe(2);

    expect(errorOutput).toHaveBeenCalledWith(expect.stringContaining('Configuration error'));
    expect(errorOutput.mock.calls.flat().join(' ')).not.toContain(token);
  });
});

describe('waitForDiscordClientReady', () => {
  it('returns immediately when the client is already ready', async () => {
    const client = { isReady: () => true };

    await expect(waitForDiscordClientReady(client, 10, 1)).resolves.toBeUndefined();
  });

  it('waits for a client that becomes ready shortly after login', async () => {
    let ready = false;
    const client = { isReady: () => ready };
    setTimeout(() => {
      ready = true;
    }, 5);

    await expect(waitForDiscordClientReady(client, 100, 1)).resolves.toBeUndefined();
  });

  it('fails with a clear timeout when the client never becomes ready', async () => {
    const client = { isReady: () => false };

    await expect(waitForDiscordClientReady(client, 5, 1)).rejects.toThrow(
      'Discord client did not become ready within 5 ms after login.',
    );
  });
});
