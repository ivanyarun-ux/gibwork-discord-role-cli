import { describe, expect, it, vi } from 'vitest';
import type { GuildMessageSearchRequest } from '../src/message-search.js';
import { findMessageChannelWithSearch } from '../src/message-search.js';

type SearchResult = Awaited<ReturnType<GuildMessageSearchRequest>>;

function searchResult(value: unknown): SearchResult {
  return value as SearchResult;
}

describe('findMessageChannelWithSearch', () => {
  it('uses a narrow snowflake range and returns the exact message channel', async () => {
    const messageId = '100000000000000000';
    const search = vi.fn<GuildMessageSearchRequest>().mockResolvedValue(searchResult({
      messages: [[
        { id: '99999999999999999', channel_id: 'wrong-channel' },
        { id: messageId, channel_id: 'right-channel' },
      ]],
    }));

    await expect(findMessageChannelWithSearch(messageId, search)).resolves.toBe('right-channel');

    const query = search.mock.calls[0]?.[0];
    expect(query?.get('limit')).toBe('25');
    expect(query?.get('min_id')).toBe('99999999999999999');
    expect(query?.get('max_id')).toBe('100000000000000001');
  });

  it('waits and retries when the Discord search index is not ready', async () => {
    const messageId = '100000000000000000';
    const search = vi.fn<GuildMessageSearchRequest>()
      .mockResolvedValueOnce(searchResult({ code: 110_000, retry_after: 2 }))
      .mockResolvedValueOnce(searchResult({
        messages: [[{ id: messageId, channel_id: 'channel-after-retry' }]],
      }));
    const sleep = vi.fn<(milliseconds: number) => Promise<void>>(() => Promise.resolve());

    await expect(
      findMessageChannelWithSearch(messageId, search, { sleep }),
    ).resolves.toBe('channel-after-retry');
    expect(search).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledOnce();
    expect(sleep).toHaveBeenCalledWith(2_000);
  });

  it('enforces a minimum one-second retry delay', async () => {
    const search = vi.fn<GuildMessageSearchRequest>()
      .mockResolvedValueOnce(searchResult({ code: 110_000, retry_after: 0 }))
      .mockResolvedValueOnce(searchResult({ messages: [] }));
    const sleep = vi.fn<(milliseconds: number) => Promise<void>>(() => Promise.resolve());

    await findMessageChannelWithSearch('100000000000000000', search, { sleep });

    expect(sleep).toHaveBeenCalledWith(1_000);
  });

  it('fails after the configured number of search-index retries', async () => {
    const search = vi.fn<GuildMessageSearchRequest>().mockResolvedValue(
      searchResult({ code: 110_000, retry_after: 1 }),
    );
    const sleep = vi.fn<(milliseconds: number) => Promise<void>>(() => Promise.resolve());

    await expect(
      findMessageChannelWithSearch('100000000000000000', search, { maxAttempts: 2, sleep }),
    ).rejects.toThrow('Discord message search index was still unavailable after 2 attempts.');
    expect(search).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it('returns null when search has no exact message match', async () => {
    const search = vi.fn<GuildMessageSearchRequest>().mockResolvedValue(searchResult({
      messages: [[{ id: '100000000000000001', channel_id: 'nearby-channel' }]],
    }));

    await expect(
      findMessageChannelWithSearch('100000000000000000', search),
    ).resolves.toBeNull();
  });
});
