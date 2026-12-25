import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import en from '../src/i18n/locales/en.json';
import de from '../src/i18n/locales/de.json';
import { applyLanguage, isText, resolveLanguage, t } from '../src/i18n';
import { ago } from '../src/lib/baseHealth';

function flatten(node: object, prefix = ''): Record<string, string> {
  return Object.entries(node).reduce<Record<string, string>>((out, [k, v]) => {
    if (typeof v === 'string') out[prefix + k] = v;
    else Object.assign(out, flatten(v as object, `${prefix}${k}.`));
    return out;
  }, {});
}

const placeholders = (s: string) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  );

describe('translations', () => {
  afterEach(() => void applyLanguage('en'));
  const english = flatten(en);
  const german = flatten(de);

  it('has the same keys and placeholders in every language', () => {
    assert.deepEqual(Object.keys(german).sort(), Object.keys(english).sort());
    for (const [key, text] of Object.entries(english)) assert.deepEqual(placeholders(german[key]!), placeholders(text), key);
  });

  it('has a text for every key the code names', () => {
    const root = join(import.meta.dirname, '..');
    for (const file of [...sources(join(root, 'app')), ...sources(join(root, 'src'))]) {
      for (const m of readFileSync(file, 'utf8').matchAll(/(?<![\w.])t\('([^']+)'/g)) {
        assert.ok(english[m[1]!] !== undefined, `${m[1]} used in ${file}`);
      }
    }
  });

  it('follows the phone unless a language was chosen', () => {
    assert.equal(resolveLanguage('system', 'de-AT'), 'de');
    assert.equal(resolveLanguage('system', 'fr-FR'), 'en');
    assert.equal(resolveLanguage('en', 'de-DE'), 'en');
  });

  it('recognises a stored message saved in another language', () => {
    applyLanguage('de');
    const saved = t('phoneShare.noLocation');
    applyLanguage('en');
    assert.ok(isText(saved, 'phoneShare.noLocation'));
    assert.ok(!isText('something else', 'phoneShare.noLocation'));
  });

  it('switches language, fills placeholders and picks the singular', () => {
    applyLanguage('de');
    assert.equal(t('common.cancel'), 'Abbrechen');
    assert.equal(t('common.detections', { count: 1 }), '1 Erkennung');
    assert.equal(t('common.detections', { count: 3 }), '3 Erkennungen');
    assert.equal(ago(new Date(0).toISOString(), 3 * 3600_000), 'vor 3 Stunden');
    applyLanguage('en');
    assert.equal(t('common.cancel'), 'Cancel');
  });
});
