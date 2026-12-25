import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NABU_LIST_VERSION } from '../src/lib/nabuPortraits';
import { fetchWikipediaUrl, nabuUrl } from '../src/lib/speciesLinks';

const answer = (page: object) => new Response(JSON.stringify({ query: { pages: [page] } }));

describe('NABU portrait link', () => {
  it('finds a species by the name NABU uses and by a synonym', () => {
    const base = 'https://www.nabu.de/natur-und-artenwissen/voegel/vogelportraets';
    assert.equal(nabuUrl('Turdus merula'), `${base}/amsel`);
    assert.equal(nabuUrl('Dendrocopos minor'), `${base}/kleinspecht`);
    assert.equal(nabuUrl('Dryobates minor'), `${base}/kleinspecht`);
  });
  it('has no link for a species without a portrait', () => {
    assert.equal(nabuUrl('Cyanocitta cristata'), null);
    assert.equal(nabuUrl(''), null);
    assert.equal(nabuUrl('constructor'), null);
  });
  it('was rebuilt for this app version', () => {
    const app = JSON.parse(readFileSync(join(import.meta.dirname, '../app.json'), 'utf8')) as { expo: { version: string } };
    assert.equal(NABU_LIST_VERSION, app.expo.version, 'run: pnpm nabu');
  });
});

describe('Wikipedia link', () => {
  it('uses the article in the app language', async () => {
    const asked: string[] = [];
    const f = (async (url: string) => {
      asked.push(url);
      return answer({ title: 'Amsel', fullurl: 'https://de.wikipedia.org/wiki/Amsel' });
    }) as unknown as typeof fetch;
    assert.equal(await fetchWikipediaUrl('Turdus merula', 'de', f), 'https://de.wikipedia.org/wiki/Amsel');
    assert.equal(asked.length, 1);
    assert.match(asked[0]!, /^https:\/\/de\.wikipedia\.org\/.*titles=Turdus\+merula/);
  });
  it('falls back to English, then to no link', async () => {
    const missing = { title: 'X y', missing: true, fullurl: 'https://de.wikipedia.org/wiki/X_y' };
    const onlyEnglish = (async (url: string) =>
      answer(url.includes('//en.') ? { title: 'X', fullurl: 'https://en.wikipedia.org/wiki/X' } : missing)) as unknown as typeof fetch;
    assert.equal(await fetchWikipediaUrl('X y', 'de', onlyEnglish), 'https://en.wikipedia.org/wiki/X');
    assert.equal(await fetchWikipediaUrl('X y', 'de', (async () => answer(missing)) as unknown as typeof fetch), null);
  });
  it('reports an error instead of "no article" when Wikipedia does not answer', async () => {
    const f = (async () => new Response('', { status: 429 })) as unknown as typeof fetch;
    await assert.rejects(fetchWikipediaUrl('Turdus merula', 'en', f), /429/);
  });
});
