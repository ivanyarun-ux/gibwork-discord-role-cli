import { describe, expect, it, vi } from 'vitest';
import type { LogSink, MemberSnapshot, Participant, RoleGateway } from '../src/model.js';
import { runRoleChanges } from '../src/role-runner.js';

const ROLE_ID = 'role-1';

function participant(id: string, options: { isBot?: boolean; label?: string } = {}): Participant {
  return {
    id,
    label: options.label ?? `User ${id}`,
    isBot: options.isBot ?? false,
    sources: ['test'],
  };
}

function member(id: string, roleIds: readonly string[] = []): MemberSnapshot {
  return {
    id,
    label: `Member ${id}`,
    roleIds: new Set(roleIds),
  };
}

function logger() {
  return {
    info: vi.fn<(message: string) => void>(),
    warn: vi.fn<(message: string) => void>(),
    error: vi.fn<(message: string) => void>(),
  } satisfies LogSink;
}

function gateway(fetchMember: RoleGateway['fetchMember']): {
  gateway: RoleGateway;
  addRole: ReturnType<typeof vi.fn<RoleGateway['addRole']>>;
  removeRole: ReturnType<typeof vi.fn<RoleGateway['removeRole']>>;
} {
  const addRole = vi.fn<RoleGateway['addRole']>(() => Promise.resolve());
  const removeRole = vi.fn<RoleGateway['removeRole']>(() => Promise.resolve());
  return {
    gateway: { fetchMember, addRole, removeRole },
    addRole,
    removeRole,
  };
}

describe('runRoleChanges', () => {
  it('adds only missing roles and treats an existing role as an idempotent success', async () => {
    const fetchMember = vi.fn<RoleGateway['fetchMember']>((userId) => {
      return Promise.resolve(userId === 'has-role' ? member(userId, [ROLE_ID]) : member(userId));
    });
    const roleGateway = gateway(fetchMember);
    const log = logger();

    const summary = await runRoleChanges({
      participants: [participant('has-role'), participant('needs-role')],
      roleId: ROLE_ID,
      action: 'ADD',
      dryRun: false,
      includeBots: false,
      gateway: roleGateway.gateway,
      logger: log,
    });

    expect(summary).toEqual({
      found: 2,
      changed: 1,
      planned: 0,
      unchanged: 1,
      skippedBots: 0,
      notInGuild: 0,
      failed: 0,
    });
    expect(roleGateway.addRole).toHaveBeenCalledOnce();
    expect(roleGateway.addRole).toHaveBeenCalledWith('needs-role', ROLE_ID);
    expect(roleGateway.removeRole).not.toHaveBeenCalled();
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining('[ALREADY_HAS_ROLE]'));
  });

  it('removes only present roles and treats an absent role as an idempotent success', async () => {
    const fetchMember = vi.fn<RoleGateway['fetchMember']>((userId) => {
      return Promise.resolve(userId === 'has-role' ? member(userId, [ROLE_ID]) : member(userId));
    });
    const roleGateway = gateway(fetchMember);

    const summary = await runRoleChanges({
      participants: [participant('has-role'), participant('no-role')],
      roleId: ROLE_ID,
      action: 'REMOVE',
      dryRun: false,
      includeBots: false,
      gateway: roleGateway.gateway,
      logger: logger(),
    });

    expect(summary.changed).toBe(1);
    expect(summary.unchanged).toBe(1);
    expect(roleGateway.removeRole).toHaveBeenCalledOnce();
    expect(roleGateway.removeRole).toHaveBeenCalledWith('has-role', ROLE_ID);
    expect(roleGateway.addRole).not.toHaveBeenCalled();
  });

  it('skips bots and reports users who are no longer in the guild', async () => {
    const fetchMember = vi.fn<RoleGateway['fetchMember']>(() => Promise.resolve(null));
    const roleGateway = gateway(fetchMember);
    const log = logger();

    const summary = await runRoleChanges({
      participants: [participant('bot', { isBot: true }), participant('missing')],
      roleId: ROLE_ID,
      action: 'ADD',
      dryRun: false,
      includeBots: false,
      gateway: roleGateway.gateway,
      logger: log,
    });

    expect(summary.skippedBots).toBe(1);
    expect(summary.notInGuild).toBe(1);
    expect(fetchMember).toHaveBeenCalledOnce();
    expect(fetchMember).toHaveBeenCalledWith('missing');
    expect(roleGateway.addRole).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('[NOT_IN_GUILD]'));
  });

  it('plans changes in dry-run mode without calling mutation methods', async () => {
    const fetchMember = vi.fn<RoleGateway['fetchMember']>((userId) => Promise.resolve(member(userId)));
    const roleGateway = gateway(fetchMember);
    const log = logger();

    const summary = await runRoleChanges({
      participants: [participant('one'), participant('two')],
      roleId: ROLE_ID,
      action: 'ADD',
      dryRun: true,
      includeBots: false,
      gateway: roleGateway.gateway,
      logger: log,
    });

    expect(summary.planned).toBe(2);
    expect(summary.changed).toBe(0);
    expect(roleGateway.addRole).not.toHaveBeenCalled();
    expect(roleGateway.removeRole).not.toHaveBeenCalled();
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining('[DRY_RUN_ADD]'));
  });

  it('records a per-user failure and continues processing later users', async () => {
    const fetchMember = vi.fn<RoleGateway['fetchMember']>((userId) => Promise.resolve(member(userId)));
    const roleGateway = gateway(fetchMember);
    roleGateway.addRole
      .mockRejectedValueOnce(Object.assign(new Error('Missing Permissions'), { code: 50_013 }))
      .mockResolvedValueOnce(undefined);
    const log = logger();

    const summary = await runRoleChanges({
      participants: [participant('fails'), participant('succeeds')],
      roleId: ROLE_ID,
      action: 'ADD',
      dryRun: false,
      includeBots: false,
      gateway: roleGateway.gateway,
      logger: log,
    });

    expect(summary.failed).toBe(1);
    expect(summary.changed).toBe(1);
    expect(roleGateway.addRole).toHaveBeenCalledTimes(2);
    expect(roleGateway.addRole).toHaveBeenNthCalledWith(2, 'succeeds', ROLE_ID);
    expect(log.error).toHaveBeenCalledWith(
      expect.stringContaining('[FAILED] User fails (fails): Missing Permissions (code 50013)'),
    );
  });

  it('deduplicates repeated participants before applying role changes', async () => {
    const fetchMember = vi.fn<RoleGateway['fetchMember']>((userId) => Promise.resolve(member(userId)));
    const roleGateway = gateway(fetchMember);

    const summary = await runRoleChanges({
      participants: [participant('same'), participant('same', { label: 'Latest label' })],
      roleId: ROLE_ID,
      action: 'ADD',
      dryRun: false,
      includeBots: false,
      gateway: roleGateway.gateway,
      logger: logger(),
    });

    expect(summary.found).toBe(1);
    expect(fetchMember).toHaveBeenCalledOnce();
    expect(roleGateway.addRole).toHaveBeenCalledOnce();
  });
});
