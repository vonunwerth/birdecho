/**
 * Translations. Texts live in ./locales/<language>.json, grouped by area; t() looks one up by its dotted key.
 * Placeholders are written {name}. A key with a count uses "<key>_one" for exactly 1 when that entry exists.
 * No React and no native code here, so library code and the Node test runner can use it. English is the
 * fallback and the state before the app has applied the user's choice.
 */
import en from './locales/en.json';
import de from './locales/de.json';

export const LANGUAGES = ['en', 'de'] as const;
export type Language = (typeof LANGUAGES)[number];
/** What the user picked in Settings; 'system' follows the phone. */
export type LanguagePreference = Language | 'system';

const DICTIONARIES: Record<Language, unknown> = { en, de };
/** Each language's own name, shown untranslated in the picker. */
export const LANGUAGE_NAMES: Record<Language, string> = { en: 'English', de: 'Deutsch' };

let language: Language = 'en';
let preference: LanguagePreference = 'system';

/** The phone's locale tag, e.g. "de-AT"; '' when it cannot be determined. */
function deviceLocale(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale ?? '';
  } catch {
    return '';
  }
}

const base = (tag: string) => tag.split(/[-_]/)[0]!.toLowerCase();

export function resolveLanguage(pref: LanguagePreference, device: string = deviceLocale()): Language {
  if (pref !== 'system') return pref;
  return LANGUAGES.find((l) => l === base(device)) ?? 'en';
}

export function applyLanguage(pref: LanguagePreference): Language {
  preference = pref;
  language = resolveLanguage(pref);
  return language;
}

export const getLanguage = (): Language => language;
export const getPreference = (): LanguagePreference => preference;

/**
 * Locale for dates and numbers: undefined (the phone's own, with its regional habits) unless the user chose a
 * language the phone is not set to.
 */
export function formatLocale(): string | undefined {
  if (preference === 'system' || base(deviceLocale()) === language) return undefined;
  return language;
}

function lookup(dictionary: unknown, key: string): string | undefined {
  let node: unknown = dictionary;
  for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
  return typeof node === 'string' ? node : undefined;
}

/** Whether a stored message is this key's text in any language: it may have been saved before a language change. */
export function isText(value: string | undefined, key: string): boolean {
  return value !== undefined && LANGUAGES.some((l) => lookup(DICTIONARIES[l], key) === value);
}

export function t(key: string, params: Record<string, string | number> = {}): string {
  const dictionary = DICTIONARIES[language];
  const one = params.count === 1 ? lookup(dictionary, `${key}_one`) : undefined;
  const text = one ?? lookup(dictionary, key) ?? lookup(en, key) ?? key;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole));
}
