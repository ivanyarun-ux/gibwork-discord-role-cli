import { describe, expect, it, vi } from 'vitest';
import type { CursorPageOptions } from '../src/pagination.js';
import { fetchAllCursorItems } from '../src/pagination.js';

interface TestItem {
  id: string;
  value: number;
}

function itemId(number: number): string {
  return number.toString().padStart(18, '0');
}

describe('fetchAllCursorItems', () => {
  it('fetches 205 users in pages of 100, 100, and 5', async () => {
    const allItems: TestItem[] = Array.from({ length: 205 }, (_, index) => ({
      id: itemId(index + 1),
      value: index + 1,
    }));
    const fetchPage = vi.fn((options: CursorPageOptions): Promise<readonly TestItem[]> => {
      const start = options.after === undefined
        ? 0
        : allItems.findIndex((entry) => entry.id === options.after) + 1;
      return Promise.resolve(allItems.slice(start, start + options.limit));
    });

    const result = await fetchAllCursorItems(fetchPage);

    expect(result).toEqual(allItems);
    expect(fetchPage).toHaveBeenCalledTimes(3);
    expect(fetchPage).toHaveBeenNthCalledWith(1, { limit: 100 });
    expect(fetchPage).toHaveBeenNthCalledWith(2, { limit: 100, after: itemId(100) });
    expect(fetchPage).toHaveBeenNthCalledWith(3, { limit: 100, after: itemId(200) });
  });

  it('deduplicates IDs across pages and keeps the newest value', async () => {
    const fetchPage = vi.fn(({ after }: CursorPageOptions): Promise<readonly TestItem[]> => {
      if (after === undefined) {
        return Promise.resolve([
          { id: 'a', value: 1 },
          { id: 'b', value: 1 },
        ]);
      }
      if (after === 'b') {
        return Promise.resolve([
          { id: 'b', value: 2 },
          { id: 'c', value: 3 },
        ]);
      }
      return Promise.resolve([]);
    });

    await expect(fetchAllCursorItems(fetchPage, 2)).resolves.toEqual([
      { id: 'a', value: 1 },
      { id: 'b', value: 2 },
      { id: 'c', value: 3 },
    ]);
  });

  it('fails instead of looping when a cursor repeats', async () => {
    const fetchPage = vi.fn(({ after }: CursorPageOptions): Promise<readonly TestItem[]> => {
      return Promise.resolve(after === undefined
        ? [{ id: 'a', value: 1 }, { id: 'b', value: 2 }]
        : [{ id: 'c', value: 3 }, { id: 'b', value: 4 }]);
    });

    await expect(fetchAllCursorItems(fetchPage, 2)).rejects.toThrow(
      'Pagination cursor did not advance after user b.',
    );
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it.each([0, 1.5, 101])('rejects invalid page size %s', async (pageSize) => {
    await expect(fetchAllCursorItems(() => Promise.resolve([]), pageSize)).rejects.toThrow(RangeError);
  });
});
