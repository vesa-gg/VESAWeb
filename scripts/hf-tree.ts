/**
 * HuggingFace's tree API returns at most 1000 entries per request and gives
 * the next page in a `Link: <...>; rel="next"` header. The scrims dataset
 * passed 970 entries in Dec 2026, so every listing must follow that header.
 */

export interface HFTreeEntry {
  type: string;
  path: string;
  size?: number;
}

/** The rel="next" URL from a Link header, if there is one. */
export function nextPageUrl(link: string | null): string | null {
  return link?.match(/<([^>]+)>\s*;\s*rel="next"/)?.[1] ?? null;
}

/** Every entry of a tree listing, across all pages. */
export async function fetchAllTreePages(url: string): Promise<HFTreeEntry[]> {
  const entries: HFTreeEntry[] = [];
  let next: string | null = url;
  while (next) {
    const res = await fetch(next);
    if (!res.ok) throw new Error(`HF tree API responded ${res.status} for ${next}`);
    entries.push(...((await res.json()) as HFTreeEntry[]));
    next = nextPageUrl(res.headers.get('link'));
  }
  return entries;
}
