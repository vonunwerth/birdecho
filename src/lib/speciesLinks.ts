import { NABU_PORTRAITS } from './nabuPortraits';
import { USER_AGENT } from './remoteImage';
import type { Language } from '../i18n';

/** The NABU bird portrait of a species, or null when NABU has none. */
export function nabuUrl(scientificName: string): string | null {
  const name = scientificName.trim();
  const page = Object.hasOwn(NABU_PORTRAITS, name) ? NABU_PORTRAITS[name] : undefined;
  return page ? `https://www.nabu.de/natur-und-artenwissen/voegel/vogelportraets/${page}` : null;
}

/**
 * The Wikipedia article on a species in this language, else the English one, else null. Wikipedia redirects
 * scientific names to the article. Throws when Wikipedia cannot be reached, so "no article" is only cached when true.
 */
export async function fetchWikipediaUrl(scientificName: string, language: Language, f: typeof fetch = fetch): Promise<string | null> {
  for (const lang of new Set([language, 'en'])) {
    const query = new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', redirects: '1', prop: 'info', inprop: 'url', titles: scientificName.trim(),
    });
    const res = await f(`https://${lang}.wikipedia.org/w/api.php?${query}`, { headers: { 'User-Agent': USER_AGENT } });
    if (!res.ok) throw new Error(`Wikipedia: HTTP ${res.status}`);
    const data = (await res.json()) as { query?: { pages?: { missing?: boolean; invalid?: boolean; fullurl?: string }[] } };
    const page = data.query?.pages?.[0];
    if (page?.fullurl && !page.missing && !page.invalid) return page.fullurl;
  }
  return null;
}
