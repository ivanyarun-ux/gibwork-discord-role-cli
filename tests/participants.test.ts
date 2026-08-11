import { describe, expect, it, vi } from 'vitest';
import type { ParticipantPageItem, ParticipantPageSource } from '../src/participants.js';
import { collectParticipants } from '../src/participants.js';

function source(name: string, users: readonly ParticipantPageItem[]): ParticipantPageSource {
  return {
    name,
    fetchPage: vi.fn(() => Promise.resolve(users)),
  };
}

describe('collectParticipants', () => {
  it('deduplicates users and records every source only once', async () => {
    const reactionSource = source('reaction:👍', [
      { id: '1', label: 'Alice', isBot: false },
      { id: '2', label: 'Helper Bot', isBot: true },
    ]);
    const pollSource = source('poll:answer-1', [
      { id: '1', label: 'Alice changed', isBot: false },
      { id: '3', label: 'Bob', isBot: false },
    ]);
    const duplicateNamedSource = source('reaction:👍', [
      { id: '1', label: 'Alice', isBot: false },
    ]);

    await expect(
      collectParticipants([reactionSource, pollSource, duplicateNamedSource]),
    ).resolves.toEqual([
      { id: '1', label: 'Alice', isBot: false, sources: ['reaction:👍', 'poll:answer-1'] },
      { id: '2', label: 'Helper Bot', isBot: true, sources: ['reaction:👍'] },
      { id: '3', label: 'Bob', isBot: false, sources: ['poll:answer-1'] },
    ]);
  });

  it('passes the standard 100-user page size to each source', async () => {
    const fetchPage = vi.fn((): Promise<readonly ParticipantPageItem[]> => Promise.resolve([]));

    await collectParticipants([{ name: 'empty', fetchPage }]);

    expect(fetchPage).toHaveBeenCalledOnce();
    expect(fetchPage).toHaveBeenCalledWith({ limit: 100 });
  });
});
