import {
  Client,
  DiscordAPIError,
  GatewayIntentBits,
  PermissionFlagsBits,
  ReactionType,
  type Guild,
  type Message,
  type TextBasedChannel,
} from 'discord.js';
import { Routes, type RESTGetAPIGuildMessagesSearchResult } from 'discord-api-types/v10';
import { errorMessage } from './logger.js';
import { findMessageChannelWithSearch } from './message-search.js';
import type { LogSink, MemberSnapshot, Participant, ParticipantSourceMode, RoleGateway } from './model.js';
import { collectParticipants, type ParticipantPageSource } from './participants.js';

const UNKNOWN_MESSAGE = 10_008;
const UNKNOWN_MEMBER = 10_007;
const MISSING_ACCESS = 50_001;
const MISSING_PERMISSIONS = 50_013;

export interface LocatedMessage {
  guild: Guild;
  message: Message<true>;
}

export interface CollectedDiscordParticipants {
  participants: Participant[];
  source: Exclude<ParticipantSourceMode, 'auto'>;
}

function hasDiscordErrorCode(error: unknown, expectedCodes: readonly number[]): boolean {
  return error instanceof DiscordAPIError && expectedCodes.includes(Number(error.code));
}

function isGuildTextChannel(channel: unknown): channel is TextBasedChannel & { guildId: string } {
  if (typeof channel !== 'object' || channel === null) {
    return false;
  }

  const candidate = channel as { isTextBased?: () => boolean; isDMBased?: () => boolean; guildId?: unknown };
  return (
    candidate.isTextBased?.() === true &&
    candidate.isDMBased?.() === false &&
    typeof candidate.guildId === 'string'
  );
}

async function fetchMessageFromChannel(
  channel: TextBasedChannel & { guildId: string },
  guildId: string,
  messageId: string,
): Promise<Message<true>> {
  if (channel.guildId !== guildId) {
    throw new Error(`Channel ${channel.id} does not belong to guild ${guildId}.`);
  }

  const message = await channel.messages.fetch(messageId);
  if (!message.inGuild()) {
    throw new Error(`Message ${messageId} is not a guild message.`);
  }
  return message;
}

async function fetchDirectMessage(
  client: Client<true>,
  guildId: string,
  channelId: string,
  messageId: string,
): Promise<Message<true>> {
  const channel = await client.channels.fetch(channelId, { force: true });
  if (!isGuildTextChannel(channel)) {
    throw new Error(`Channel ${channelId} is not an accessible Discord text channel.`);
  }
  return fetchMessageFromChannel(channel, guildId, messageId);
}

async function findWithGuildSearch(
  client: Client<true>,
  guildId: string,
  messageId: string,
): Promise<Message<true> | null> {
  const channelId = await findMessageChannelWithSearch(messageId, async (query) => {
    return (await client.rest.get(Routes.guildMessagesSearch(guildId), {
      query,
    })) as RESTGetAPIGuildMessagesSearchResult;
  });

  if (channelId === null) {
    return null;
  }
  return fetchDirectMessage(client, guildId, channelId, messageId);
}

async function findByAccessibleChannelScan(
  guild: Guild,
  messageId: string,
): Promise<Message<true> | null> {
  const guildChannels = await guild.channels.fetch();
  const activeThreads = await guild.channels.fetchActiveThreads(false);
  const channels = [...guildChannels.values(), ...activeThreads.threads.values()];
  const visited = new Set<string>();

  for (const channel of channels) {
    if (!isGuildTextChannel(channel) || visited.has(channel.id)) {
      continue;
    }
    visited.add(channel.id);

    try {
      return await fetchMessageFromChannel(channel, guild.id, messageId);
    } catch (error: unknown) {
      if (hasDiscordErrorCode(error, [UNKNOWN_MESSAGE, MISSING_ACCESS, MISSING_PERMISSIONS])) {
        continue;
      }
      throw error;
    }
  }

  return null;
}

export function createDiscordClient(): Client {
  return new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.MessageContent],
    rest: {
      retries: 3,
      timeout: 15_000,
    },
  });
}

export async function locateMessage(
  client: Client<true>,
  guildId: string,
  messageId: string,
  channelId: string | undefined,
  logger: LogSink,
): Promise<LocatedMessage> {
  const guild = await client.guilds.fetch(guildId);

  if (channelId !== undefined) {
    logger.info(`Fetching message ${messageId} directly from channel ${channelId}.`);
    return { guild, message: await fetchDirectMessage(client, guildId, channelId, messageId) };
  }

  logger.info(`Searching guild ${guildId} for message ${messageId}.`);
  try {
    const searchedMessage = await findWithGuildSearch(client, guildId, messageId);
    if (searchedMessage !== null) {
      return { guild, message: searchedMessage };
    }
  } catch (error: unknown) {
    logger.warn(`Guild message search failed (${errorMessage(error)}); scanning accessible channels instead.`);
  }

  const scannedMessage = await findByAccessibleChannelScan(guild, messageId);
  if (scannedMessage !== null) {
    return { guild, message: scannedMessage };
  }

  throw new Error(
    `Message ${messageId} was not found. Pass --channel-id when it is in an archived/private thread or a restricted channel.`,
  );
}

function participantSourceForReaction(
  message: Message<true>,
  reactionKey: string,
  type: ReactionType,
): ParticipantPageSource {
  const reaction = message.reactions.cache.get(reactionKey);
  if (reaction === undefined) {
    throw new Error(`Reaction ${reactionKey} disappeared before it could be read.`);
  }

  const kind = type === ReactionType.Burst ? 'burst' : 'normal';
  return {
    name: `reaction:${reaction.emoji.identifier}:${kind}`,
    async fetchPage(options) {
      const users = await reaction.users.fetch({ ...options, type });
      return [...users.values()].map((user) => ({
        id: user.id,
        label: user.tag,
        isBot: user.bot,
      }));
    },
  };
}

function reactionSources(message: Message<true>): ParticipantPageSource[] {
  const sources: ParticipantPageSource[] = [];
  for (const [reactionKey, reaction] of message.reactions.cache) {
    if (reaction.countDetails.normal > 0) {
      sources.push(participantSourceForReaction(message, reactionKey, ReactionType.Normal));
    }
    if (reaction.countDetails.burst > 0) {
      sources.push(participantSourceForReaction(message, reactionKey, ReactionType.Burst));
    }
  }
  return sources;
}

function pollSources(message: Message<true>): ParticipantPageSource[] {
  const poll = message.poll;
  if (poll === null) {
    throw new Error(
      'This message has no readable native poll. Verify the message and enable the Message Content privileged intent.',
    );
  }

  return [...poll.answers.values()].map((answer) => ({
    name: `poll-answer:${answer.id}`,
    async fetchPage(options) {
      const users = await answer.voters.fetch(options);
      return [...users.values()].map((user) => ({
        id: user.id,
        label: user.tag,
        isBot: user.bot,
      }));
    },
  }));
}

export async function collectDiscordParticipants(
  message: Message<true>,
  requestedSource: ParticipantSourceMode,
  logger: LogSink,
): Promise<CollectedDiscordParticipants> {
  const source = requestedSource === 'auto' ? (message.poll === null ? 'reactions' : 'poll') : requestedSource;
  if (source === 'poll' && message.poll !== null && !message.poll.resultsFinalized) {
    logger.warn('The poll is still open; this run uses the current voter snapshot.');
  }

  const sources = source === 'poll' ? pollSources(message) : reactionSources(message);
  if (sources.length === 0) {
    throw new Error(`The message currently has no ${source === 'poll' ? 'poll answers' : 'reactions'} to process.`);
  }
  const participants = await collectParticipants(sources);
  if (participants.length === 0) {
    throw new Error(`No users were found in the selected ${source} source; no role changes were attempted.`);
  }
  return { participants, source };
}

export async function createRoleGateway(guild: Guild, roleId: string): Promise<RoleGateway> {
  const [role, me] = await Promise.all([guild.roles.fetch(roleId, { force: true }), guild.members.fetchMe({ force: true })]);

  if (role === null) {
    throw new Error(`Role ${roleId} was not found in guild ${guild.id}.`);
  }
  if (role.id === guild.roles.everyone.id) {
    throw new Error('The @everyone role cannot be added or removed.');
  }
  if (role.managed) {
    throw new Error(`Role ${role.name} is managed by an integration and cannot be changed manually.`);
  }
  if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) {
    throw new Error('The Discord bot does not have the Manage Roles permission.');
  }
  if (me.roles.highest.comparePositionTo(role) <= 0) {
    throw new Error(`Move the bot role above the target role ${role.name} in the Discord role hierarchy.`);
  }

  return {
    async fetchMember(userId: string): Promise<MemberSnapshot | null> {
      try {
        const member = await guild.members.fetch({ user: userId, force: true, cache: false });
        return {
          id: member.id,
          label: member.displayName,
          roleIds: new Set(member.roles.cache.keys()),
        };
      } catch (error: unknown) {
        if (hasDiscordErrorCode(error, [UNKNOWN_MEMBER])) {
          return null;
        }
        throw error;
      }
    },
    async addRole(userId: string, targetRoleId: string): Promise<void> {
      await guild.members.addRole({
        user: userId,
        role: targetRoleId,
        reason: 'One-shot role update from message participants',
      });
    },
    async removeRole(userId: string, targetRoleId: string): Promise<void> {
      await guild.members.removeRole({
        user: userId,
        role: targetRoleId,
        reason: 'One-shot role update from message participants',
      });
    },
  };
}
