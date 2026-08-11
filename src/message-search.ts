import type { RESTGetAPIGuildMessagesSearchResult } from 'discord-api-types/v10';

const INDEX_NOT_READY_CODE = 110_000;

export type GuildMessageSearchRequest = (
  query: URLSearchParams,
) => Promise<RESTGetAPIGuildMessagesSearchResult>;

export interface SearchOptions {
  maxAttempts?: number;
  sleep?: (milliseconds: number) => Promise<void>;
}

function defaultSleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

export async function findMessageChannelWithSearch(
  messageId: string,
  search: GuildMessageSearchRequest,
  options: SearchOptions = {},
): Promise<string | null> {
  const maxAttempts = options.maxAttempts ?? 4;
  const sleep = options.sleep ?? defaultSleep;
  const numericId = BigInt(messageId);
  const query = new URLSearchParams({
    limit: '25',
    min_id: (numericId - 1n).toString(),
    max_id: (numericId + 1n).toString(),
  });

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const result = await search(query);
    if ('code' in result && result.code === INDEX_NOT_READY_CODE) {
      if (attempt === maxAttempts) {
        throw new Error(`Discord message search index was still unavailable after ${maxAttempts} attempts.`);
      }

      const retryMilliseconds = Math.max(result.retry_after, 1) * 1_000;
      await sleep(retryMilliseconds);
      continue;
    }

    if ('messages' in result) {
      for (const group of result.messages) {
        const exact = group.find((message) => message.id === messageId);
        if (exact !== undefined) {
          return exact.channel_id;
        }
      }
    }

    return null;
  }

  return null;
}
