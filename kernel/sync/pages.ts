/**
 * Reads a list page by page until a short page ends it, handing each page over
 * before the next is asked for, so a failure half way keeps what was written.
 *
 * `cutShort` says the page limit ended the reading instead, with rows still
 * unread. It is not a detail: a list cut short looks exactly like a whole one,
 * so a caller that compares, counts or moves a mark must refuse it.
 */
export async function readPages<Row>(
  read: (skip: number, top: number) => Promise<Row[]>,
  { size, maxPages }: { size: number; maxPages: number },
  onPage: (rows: Row[]) => void | Promise<void>,
): Promise<{ rows: number; pages: number; cutShort: boolean }> {
  let rows = 0;
  for (let page = 0; page < maxPages; page++) {
    const batch = await read(rows, size);
    if (batch.length > 0) await onPage(batch);
    rows += batch.length;
    if (batch.length < size) return { rows, pages: page + 1, cutShort: false };
  }
  return { rows, pages: maxPages, cutShort: true };
}
