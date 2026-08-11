import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConsoleLogger, errorMessage, redactSecret } from '../src/logger.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('redactSecret', () => {
  it('redacts every token occurrence and strips log-control characters', () => {
    const token = 'super-secret-token';

    const result = redactSecret(`first ${token}\nsecond ${token}\u0000`, token);

    expect(result).toBe('first [REDACTED]?second [REDACTED]?');
    expect(result).not.toContain(token);
  });

  it('still sanitizes control characters when the secret is empty', () => {
    expect(redactSecret('safe\r\nnext', '')).toBe('safe??next');
  });
});

describe('ConsoleLogger', () => {
  it('never writes the Discord token to console output', () => {
    const token = 'discord-token-that-must-not-leak';
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    new ConsoleLogger(token).error(`request failed with ${token}`);

    expect(output).toHaveBeenCalledTimes(1);
    const line = String(output.mock.calls[0]?.[0]);
    expect(line).toContain('ERROR request failed with [REDACTED]');
    expect(line).not.toContain(token);
  });
});

describe('errorMessage', () => {
  it('includes a Discord error code when one is available', () => {
    const error = Object.assign(new Error('Missing Permissions'), { code: 50_013 });

    expect(errorMessage(error)).toBe('Missing Permissions (code 50013)');
    expect(errorMessage('plain failure')).toBe('plain failure');
  });
});
