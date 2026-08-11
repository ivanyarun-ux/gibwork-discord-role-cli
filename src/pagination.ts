export interface CursorPageOptions {
  limit: number;
  after?: string;
}

export interface CursorItem {
  id: string;
}

export async function fetchAllCursorItems<T extends CursorItem>(
  fetchPage: (options: CursorPageOptions) => Promise<readonly T[]>,
  pageSize = 100,
  maxPages = 10_000,
): Promise<T[]> {
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw new RangeError('pageSize must be an integer between 1 and 100.');
  }

  const items = new Map<string, T>();
  let after: string | undefined;

  for (let pageNumber = 0; pageNumber < maxPages; pageNumber += 1) {
    const options: CursorPageOptions = after === undefined ? { limit: pageSize } : { limit: pageSize, after };
    const page = await fetchPage(options);

    if (page.length === 0) {
      return [...items.values()];
    }

    for (const item of page) {
      items.set(item.id, item);
    }

    const nextCursor = page.at(-1)?.id;
    if (nextCursor === undefined) {
      return [...items.values()];
    }
    if (nextCursor === after) {
      throw new Error(`Pagination cursor did not advance after user ${nextCursor}.`);
    }

    after = nextCursor;
    if (page.length < pageSize) {
      return [...items.values()];
    }
  }

  throw new Error(`Pagination exceeded the safety limit of ${maxPages} pages.`);
}
