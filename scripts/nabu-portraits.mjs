// Rebuilds src/lib/nabuPortraits.ts: scientific name -> page name of the NABU bird portrait.
// Run for every release, after changing the version in app.json: pnpm nabu
// (tests/speciesLinks.test.ts fails when the list was made for another version.)
//
// NABU's sitemap lists the portraits and each page states its scientific name. Stations may use another name for the
// same species (Dryobates minor, Dendrocopos minor), so the synonyms German Wikipedia redirects are added too.
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const VERSION = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')).expo.version;
const OUT = new URL('../src/lib/nabuPortraits.ts', import.meta.url);
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; species-link-generator)' };
const PORTRAIT = /https:\/\/www\.nabu\.de\/natur-und-artenwissen\/voegel\/vogelportraets\/([a-z0-9-]+)(?=<)/g;
const BINOMIAL = /^[A-Z][a-z]+ [a-z]{3,}$/;

async function get(url) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: HEADERS });
    if (res.ok) return res.text();
    if (attempt === 3) throw new Error(`HTTP ${res.status}: ${url}`);
    await sleep(1000 * (Number(res.headers.get('retry-after')) || 30 * attempt));
  }
}

/** "minor" and "minus" style endings change with the genus; the stem does not. */
const stem = (name) => name.split(' ')[1].replace(/(us|a|um|is|e|os|on)$/, '');

const slugs = [...new Set([...(await get('https://www.nabu.de/sitemap.xml')).matchAll(PORTRAIT)].map((m) => m[1]))];
const own = new Map();
const headings = new Map();
for (const slug of slugs) {
  const html = await get(`https://www.nabu.de/natur-und-artenwissen/voegel/vogelportraets/${slug}`);
  const heading = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1].replace(/<[^>]+>/g, '').trim();
  const latin = /role="doc-subtitle"[^>]*>([^<]*)</.exec(html)?.[1].replace(/\s+/g, ' ').trim() ?? '';
  const name = /^(?!Artensteckbrief)[A-Z][a-z]+ [a-z]{3,}/.exec(latin)?.[0];
  if (!name) console.warn(`no scientific name: ${slug} (${heading}: "${latin}")`);
  else if (own.has(name)) console.warn(`two portraits for ${name}: ${own.get(name)}, ${slug}`);
  else {
    own.set(name, slug);
    headings.set(name, heading);
  }
  await sleep(300);
}

const synonyms = new Map();
// Looked up by both names: Wikipedia does not know every scientific name NABU uses (Parus cristatus).
const lookups = [...own.keys()].flatMap((name) => [[name, name], [headings.get(name), name]]).filter(([title]) => title);
for (let i = 0; i < lookups.length; i += 50) {
  const batch = lookups.slice(i, i + 50);
  for (let more = {}; more; ) {
    const query = new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', redirects: '1', prop: 'redirects', rdlimit: '500',
      titles: batch.map(([title]) => title).join('|'), ...more,
    });
    const answer = JSON.parse(await get(`https://de.wikipedia.org/w/api.php?${query}`));
    for (const [lookup, name] of batch) {
      const title = answer.query.redirects?.find((r) => r.from === lookup)?.to ?? lookup;
      const article = answer.query.pages.find((p) => p.title === title);
      for (const { title: other } of article?.redirects ?? []) {
        // An article about several species redirects their names too: then only take the same species name.
        if (BINOMIAL.test(other) && (title === headings.get(name) || stem(other) === stem(name))) {
          synonyms.set(other, (synonyms.get(other) ?? new Set()).add(own.get(name)));
        }
      }
    }
    more = answer.continue;
    await sleep(2000);
  }
}

// A changed page layout must not quietly empty the list.
if (own.size < 250) throw new Error(`Only ${own.size} names from ${slugs.length} portraits; the old list is kept.`);

const result = new Map(own);
for (const [name, pages] of synonyms) if (!own.has(name) && pages.size === 1) result.set(name, [...pages][0]);
const lines = [...result].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, slug]) => `  '${name}': '${slug}',\n`);
writeFileSync(
  OUT,
  `/** Scientific name -> page name of the NABU bird portrait. Made by scripts/nabu-portraits.mjs; do not edit by hand. */
export const NABU_PORTRAITS: Readonly<Record<string, string>> = {\n${lines.join('')}};\n\n/** The app version this list was made for; each release makes it again. */
export const NABU_LIST_VERSION = '${VERSION}';\n`,
);
console.log(`${slugs.length} portraits, ${own.size} names, ${result.size - own.size} synonyms`);
