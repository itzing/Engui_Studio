export type TagFilter = { all: string[]; any: string[]; none: string[] };
export const canonicalTag = (s: string) => s.trim().toLowerCase().replace(/\s+/g, '_');
export function parseTagFilter(query: string): TagFilter {
  if (query.length > 2000) throw new Error('INVALID_FILTER');
  const result: TagFilter = { all: [], any: [], none: [] };
  const tokens = query.match(/(?:any:|-)?"[^"]+"|[^\s]+/g) || [];
  for (let token of tokens) {
    let mode: keyof TagFilter = 'all';
    if (token.startsWith('-')) { mode = 'none'; token = token.slice(1); }
    else if (token.startsWith('any:')) { mode = 'any'; token = token.slice(4); }
    for (const value of token.replace(/^"|"$/g, '').split(',')) {
      const tag = canonicalTag(value); if (tag && !result[mode].includes(tag)) result[mode].push(tag);
    }
  }
  if (result.all.length + result.any.length + result.none.length > 30) throw new Error('TOO_MANY_TAGS');
  return result;
}
export function filterQuery(filter: TagFilter) { return [...filter.all, ...(filter.any.length ? ['any:' + filter.any.join(',')] : []), ...filter.none.map(tag => '-' + tag)].join(' '); }
