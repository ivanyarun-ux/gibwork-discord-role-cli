export type RoleAction = 'ADD' | 'REMOVE';

export type ParticipantSourceMode = 'auto' | 'reactions' | 'poll';

export interface RunConfig {
  token: string;
  guildId: string;
  messageId: string;
  roleId: string;
  action: RoleAction;
  source: ParticipantSourceMode;
  channelId?: string;
  dryRun: boolean;
  includeBots: boolean;
}

export interface Participant {
  id: string;
  label: string;
  isBot: boolean;
  sources: string[];
}

export interface MemberSnapshot {
  id: string;
  label: string;
  roleIds: ReadonlySet<string>;
}

export interface RoleGateway {
  fetchMember(userId: string): Promise<MemberSnapshot | null>;
  addRole(userId: string, roleId: string): Promise<void>;
  removeRole(userId: string, roleId: string): Promise<void>;
}

export interface LogSink {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export interface RoleRunSummary {
  found: number;
  changed: number;
  planned: number;
  unchanged: number;
  skippedBots: number;
  notInGuild: number;
  failed: number;
}
