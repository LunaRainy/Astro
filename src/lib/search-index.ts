import { parseSearchIndex, type SearchEntry } from './search.ts';
import { withBase } from './paths.ts';

/** A failed or invalid response never poisons the next explicit attempt. */
export function createSearchIndexStore(read: () => Promise<unknown>) {
  let cached: SearchEntry[] | undefined;
  let request: Promise<SearchEntry[]> | undefined;
  return {
    peek: () => cached,
    load() {
      return (request ||= Promise.resolve()
        .then(read)
        .then((value) => (cached = parseSearchIndex(value)))
        .catch((error) => {
          request = undefined;
          throw error;
        }));
    },
  };
}

// Quick search, the search page and the terminal share this lazy session cache.
export const searchIndex = createSearchIndexStore(async () => {
  const response = await fetch(withBase('search.json'));
  if (!response.ok) throw new Error('搜索索引暂时无法载入');
  return response.json();
});
