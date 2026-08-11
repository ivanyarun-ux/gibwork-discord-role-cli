#!/usr/bin/env node

import { ConfigurationError, parseCommand, usage, VERSION } from './config.js';
import { pathToFileURL } from 'node:url';
import {
  collectDiscordParticipants,
  createDiscordClient,
  createRoleGateway,
  locateMessage,
} from './discord-service.js';
import { ConsoleLogger, errorMessage, redactSecret } from './logger.js';
import { runRoleChanges } from './role-runner.js';

function printSummary(summary: Awaited<ReturnType<typeof runRoleChanges>>, dryRun: boolean): void {
  const heading = dryRun ? 'Dry-run summary' : 'Run summary';
  console.log(
    `${heading}: found=${summary.found}, changed=${summary.changed}, planned=${summary.planned}, ` +
      `unchanged=${summary.unchanged}, skipped_bots=${summary.skippedBots}, ` +
      `not_in_guild=${summary.notInGuild}, failed=${summary.failed}`,
  );
}

export async function waitForDiscordClientReady(
  client: { isReady(): boolean },
  timeoutMs = 10_000,
  pollIntervalMs = 25,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (!client.isReady()) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error(`Discord client did not become ready within ${timeoutMs} ms after login.`);
    }

    await new Promise<void>((resolve) => {
      setTimeout(resolve, Math.min(pollIntervalMs, remaining));
    });
  }
}

export async function runCli(
  args: readonly string[] = process.argv.slice(2),
  environment: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  let command;
  try {
    command = parseCommand(args, environment);
  } catch (error: unknown) {
    const message = error instanceof ConfigurationError ? error.message : errorMessage(error);
    console.error(`Configuration error: ${redactSecret(message, environment.DISCORD_TOKEN ?? '')}`);
    console.error('Run with --help for usage instructions.');
    return 2;
  }

  if (command.kind === 'help') {
    console.log(usage());
    return 0;
  }
  if (command.kind === 'version') {
    console.log(VERSION);
    return 0;
  }

  const { config } = command;
  const logger = new ConsoleLogger(config.token);
  const client = createDiscordClient();

  try {
    logger.info('Connecting to Discord for a one-shot role update.');
    await client.login(config.token);
    await waitForDiscordClientReady(client);
    if (!client.isReady()) {
      throw new Error('Discord client unexpectedly became unavailable after login.');
    }

    const { guild, message } = await locateMessage(
      client,
      config.guildId,
      config.messageId,
      config.channelId,
      logger,
    );
    logger.info(`Found message ${message.id} in channel ${message.channelId}.`);

    const collected = await collectDiscordParticipants(message, config.source, logger);
    logger.info(`Collected ${collected.participants.length} unique participant(s) from ${collected.source}.`);

    const gateway = await createRoleGateway(guild, config.roleId);
    const summary = await runRoleChanges({
      participants: collected.participants,
      roleId: config.roleId,
      action: config.action,
      dryRun: config.dryRun,
      includeBots: config.includeBots,
      gateway,
      logger,
    });
    printSummary(summary, config.dryRun);
    return summary.failed === 0 ? 0 : 1;
  } catch (error: unknown) {
    logger.error(`Run failed: ${errorMessage(error)}`);
    return 1;
  } finally {
    await client.destroy();
  }
}

const executedPath = process.argv[1];
if (executedPath !== undefined && import.meta.url === pathToFileURL(executedPath).href) {
  void runCli().then(
    (exitCode) => {
      process.exitCode = exitCode;
    },
    (error: unknown) => {
      console.error(
        `Unexpected failure: ${redactSecret(errorMessage(error), process.env.DISCORD_TOKEN ?? '')}`,
      );
      process.exitCode = 1;
    },
  );
}
