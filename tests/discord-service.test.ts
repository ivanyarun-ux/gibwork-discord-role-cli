import {
  Collection,
  PermissionFlagsBits,
  ReactionType,
  type Guild,
  type Message,
  type User,
} from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { collectDiscordParticipants, createRoleGateway } from '../src/discord-service.js';
import type { LogSink } from '../src/model.js';

function logger(): LogSink {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

function user(id: string, bot = false): User {
  return { id, tag: `user-${id}`, bot } as User;
}

function userCollection(...users: User[]): Collection<string, User> {
  return new Collection(users.map((entry) => [entry.id, entry]));
}

describe('collectDiscordParticipants', () => {
  it('maps normal and Burst reaction pagination into one deduplicated participant list', async () => {
    const fetchUsers = vi.fn(() => Promise.resolve(userCollection(user('1'), user('2'))));
    const reaction = {
      countDetails: { normal: 2, burst: 1 },
      emoji: { identifier: 'party' },
      users: { fetch: fetchUsers },
    };
    const message = {
      poll: null,
      reactions: { cache: new Collection([['party', reaction]]) },
    } as unknown as Message<true>;

    const result = await collectDiscordParticipants(message, 'auto', logger());

    expect(result.source).toBe('reactions');
    expect(result.participants).toHaveLength(2);
    expect(result.participants[0]?.sources).toEqual([
      'reaction:party:normal',
      'reaction:party:burst',
    ]);
    expect(fetchUsers).toHaveBeenCalledTimes(2);
    expect(fetchUsers).toHaveBeenNthCalledWith(1, { limit: 100, type: ReactionType.Normal });
    expect(fetchUsers).toHaveBeenNthCalledWith(2, { limit: 100, type: ReactionType.Burst });
  });

  it('auto-selects native polls and deduplicates multi-select voters across answers', async () => {
    const firstFetch = vi.fn(() => Promise.resolve(userCollection(user('1'), user('2'))));
    const secondFetch = vi.fn(() => Promise.resolve(userCollection(user('2'), user('3'))));
    const message = {
      poll: {
        resultsFinalized: false,
        answers: new Collection([
          [7, { id: 7, voters: { fetch: firstFetch } }],
          [42, { id: 42, voters: { fetch: secondFetch } }],
        ]),
      },
      reactions: { cache: new Collection() },
    } as unknown as Message<true>;
    const warn = vi.fn<(message: string) => void>();
    const log = { ...logger(), warn } satisfies LogSink;

    const result = await collectDiscordParticipants(message, 'auto', log);

    expect(result.source).toBe('poll');
    expect(result.participants.map((participant) => participant.id)).toEqual(['1', '2', '3']);
    expect(result.participants[1]?.sources).toEqual(['poll-answer:7', 'poll-answer:42']);
    expect(firstFetch).toHaveBeenCalledWith({ limit: 100 });
    expect(secondFetch).toHaveBeenCalledWith({ limit: 100 });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('current voter snapshot'));
  });

  it('fails safely instead of reporting success for an empty source', async () => {
    const message = {
      poll: null,
      reactions: { cache: new Collection() },
    } as unknown as Message<true>;

    await expect(collectDiscordParticipants(message, 'reactions', logger())).rejects.toThrow(
      'no reactions to process',
    );
  });
});

describe('createRoleGateway', () => {
  function fakeGuild(comparePosition = 1, hasManageRoles = true) {
    const targetRole = { id: 'target-role', name: 'Winner', managed: false };
    const member = {
      id: 'user-1',
      displayName: 'User One',
      roles: { cache: new Collection([['existing-role', {}]]) },
    };
    const addRole = vi.fn(() => Promise.resolve());
    const removeRole = vi.fn(() => Promise.resolve());
    const guild = {
      id: 'guild-1',
      roles: {
        everyone: { id: 'everyone-role' },
        fetch: vi.fn(() => Promise.resolve(targetRole)),
      },
      members: {
        fetchMe: vi.fn(() =>
          Promise.resolve({
            permissions: {
              has: vi.fn((permission: bigint) =>
                permission === PermissionFlagsBits.ManageRoles ? hasManageRoles : false,
              ),
            },
            roles: { highest: { comparePositionTo: vi.fn(() => comparePosition) } },
          }),
        ),
        fetch: vi.fn(() => Promise.resolve(member)),
        addRole,
        removeRole,
      },
    } as unknown as Guild;
    return { guild, addRole, removeRole };
  }

  it('preflights permissions and maps member and role API calls', async () => {
    const fake = fakeGuild();
    const gateway = await createRoleGateway(fake.guild, 'target-role');

    await expect(gateway.fetchMember('user-1')).resolves.toEqual({
      id: 'user-1',
      label: 'User One',
      roleIds: new Set(['existing-role']),
    });
    await gateway.addRole('user-1', 'target-role');
    await gateway.removeRole('user-1', 'target-role');

    expect(fake.addRole).toHaveBeenCalledWith(
      expect.objectContaining({ user: 'user-1', role: 'target-role' }),
    );
    expect(fake.removeRole).toHaveBeenCalledWith(
      expect.objectContaining({ user: 'user-1', role: 'target-role' }),
    );
  });

  it('rejects a target role at or above the bot role', async () => {
    const fake = fakeGuild(0);
    await expect(createRoleGateway(fake.guild, 'target-role')).rejects.toThrow('above the target role');
  });
});
