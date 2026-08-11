import { errorMessage } from './logger.js';
import type { LogSink, Participant, RoleAction, RoleGateway, RoleRunSummary } from './model.js';

export interface RunRoleChangesOptions {
  participants: readonly Participant[];
  roleId: string;
  action: RoleAction;
  dryRun: boolean;
  includeBots: boolean;
  gateway: RoleGateway;
  logger: LogSink;
}

function identity(participant: Participant): string {
  return `${participant.label} (${participant.id})`;
}

export async function runRoleChanges(options: RunRoleChangesOptions): Promise<RoleRunSummary> {
  const uniqueParticipants = new Map(options.participants.map((participant) => [participant.id, participant]));
  const summary: RoleRunSummary = {
    found: uniqueParticipants.size,
    changed: 0,
    planned: 0,
    unchanged: 0,
    skippedBots: 0,
    notInGuild: 0,
    failed: 0,
  };

  for (const participant of uniqueParticipants.values()) {
    if (participant.isBot && !options.includeBots) {
      summary.skippedBots += 1;
      options.logger.info(`[SKIPPED_BOT] ${identity(participant)}`);
      continue;
    }

    try {
      const member = await options.gateway.fetchMember(participant.id);
      if (member === null) {
        summary.notInGuild += 1;
        options.logger.warn(`[NOT_IN_GUILD] ${identity(participant)}`);
        continue;
      }

      const hasRole = member.roleIds.has(options.roleId);
      const noChangeNeeded =
        (options.action === 'ADD' && hasRole) || (options.action === 'REMOVE' && !hasRole);

      if (noChangeNeeded) {
        summary.unchanged += 1;
        const outcome = options.action === 'ADD' ? 'ALREADY_HAS_ROLE' : 'ROLE_ALREADY_ABSENT';
        options.logger.info(`[${outcome}] ${identity(participant)}`);
        continue;
      }

      if (options.dryRun) {
        summary.planned += 1;
        options.logger.info(`[DRY_RUN_${options.action}] ${identity(participant)}`);
        continue;
      }

      if (options.action === 'ADD') {
        await options.gateway.addRole(participant.id, options.roleId);
      } else {
        await options.gateway.removeRole(participant.id, options.roleId);
      }
      summary.changed += 1;
      options.logger.info(`[${options.action === 'ADD' ? 'ADDED' : 'REMOVED'}] ${identity(participant)}`);
    } catch (error: unknown) {
      summary.failed += 1;
      options.logger.error(`[FAILED] ${identity(participant)}: ${errorMessage(error)}`);
    }
  }

  return summary;
}
