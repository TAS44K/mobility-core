/** Follow a server cursor. Callers can stop once every requested record is found. */
export async function* readPages<T>(
  next: (cursor?: string) => Promise<{ data: T[]; page?: { nextCursor?: string | null } }>,
) {
  let cursor: string | undefined;
  const visited = new Set<string>();
  do {
    const page = await next(cursor);
    yield page.data;
    cursor = page.page?.nextCursor ?? undefined;
    if (cursor && visited.has(cursor)) throw new Error('The next page could not be loaded.');
    if (cursor) visited.add(cursor);
  } while (cursor);
}

/** Collect every page for bounded operations catalogues such as the vehicle and driver roster. */
export async function collectPages<T>(
  next: (cursor?: string) => Promise<{ data: T[]; page?: { nextCursor?: string | null } }>,
) {
  const all: T[] = [];
  for await (const page of readPages<T>(next)) all.push(...page);
  return all;
}
