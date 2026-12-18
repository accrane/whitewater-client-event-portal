// Reads every row of a query page by page. Supabase returns at most 1,000
// rows per request whatever .limit() asks for, so a plain select silently
// stops there. `fetchPage(from, to)` must apply .range(from, to) to a query
// with a stable order (e.g. .order("id")), so pages neither overlap nor
// skip. Stops at the first short page. Import-free for the tests.

export const SUPABASE_PAGE_SIZE = 1000;

export async function selectAllRows<T>(
  fetchPage: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  { pageSize = SUPABASE_PAGE_SIZE, maxRows = 100_000 }: { pageSize?: number; maxRows?: number } = {},
): Promise<T[]> {
  const rows: T[] = [];
  while (rows.length < maxRows) {
    const { data, error } = await fetchPage(rows.length, rows.length + pageSize - 1);
    if (error) throw new Error(error.message);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows;
}
