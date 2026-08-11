import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCli } from '../src/cli.js';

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
