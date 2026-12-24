// Every row of a query. Supabase returns at most 1000 rows a request, so: the first page with the row count, then the
// other pages all at once (one after another took seconds for a club with 14,000 booking lines).
/** q(opts) builds the query, passing opts to .select(cols, opts); give it an .order() so the pages don't overlap. */
export async function allRows(q) {
  const first = await q({ count: 'exact' }).range(0, 999);
  if (first.error) throw first.error;
  const pages = Math.ceil((first.count ?? first.data.length) / 1000);
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => q({}).range((i + 1) * 1000, (i + 2) * 1000 - 1)));
  const bad = rest.find(r => r.error);
  if (bad) throw bad.error;
  return [first, ...rest].flatMap(r => r.data || []);
}
