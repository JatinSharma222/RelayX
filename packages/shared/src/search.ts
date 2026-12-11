export type ParsedSearch = { words: string[]; from: string | null; in: string | null };

const MAX_QUERY_LENGTH = 200;

/**
 * Splits `deploy friday from:@leo_okafor in:#launch` into words and filters.
 * Words follow Postgres's own splitting (letters and digits; 99.5 and
 * example.com stay whole), so what people type lines up with the index.
 */
export function parseSearch(query: string): ParsedSearch {
  const parsed: ParsedSearch = { words: [], from: null, in: null };

  for (const part of query.slice(0, MAX_QUERY_LENGTH).split(/\s+/)) {
    const [, filter, value] = /^(from|in):[@#]?(\S+)$/i.exec(part) ?? [];
    if (filter && value && !/^[@#]$/.test(value)) {
      parsed[filter.toLowerCase() as 'from' | 'in'] = value.toLowerCase();
      continue;
    }
    if (/^(from|in):[@#]?$/i.test(part)) continue; // still being typed
    parsed.words.push(...(part.toLowerCase().match(/[\p{L}\p{N}\p{M}]+(?:\.[\p{L}\p{N}\p{M}]+)*/gu) ?? []));
  }

  return parsed;
}

/** Whether there's anything to search for yet. */
export function isSearchable(query: string): boolean {
  const { words, from, in: room } = parseSearch(query);
  return words.length > 0 || from !== null || room !== null;
}
