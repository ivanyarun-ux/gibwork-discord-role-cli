import type { LogSink } from './model.js';

function stripControlCharacters(value: string): string {
  return [...value]
    .map((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code < 32 || code === 127 ? '?' : character;
    })
    .join('');
}

export function redactSecret(value: string, secret: string): string {
  const safeValue = stripControlCharacters(value);
  return secret.length === 0 ? safeValue : safeValue.split(secret).join('[REDACTED]');
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    const code = 'code' in error ? error.code : undefined;
    const codeSuffix = typeof code === 'number' || typeof code === 'string' ? ` (code ${String(code)})` : '';
    return `${error.message}${codeSuffix}`;
  }
  return String(error);
}

export class ConsoleLogger implements LogSink {
  public constructor(private readonly secret: string) {}

  public info(message: string): void {
    this.write('INFO', message, console.log);
  }

  public warn(message: string): void {
    this.write('WARN', message, console.warn);
  }

  public error(message: string): void {
    this.write('ERROR', message, console.error);
  }

  private write(level: string, message: string, output: (line: string) => void): void {
    output(`${new Date().toISOString()} ${level} ${redactSecret(message, this.secret)}`);
  }
}
