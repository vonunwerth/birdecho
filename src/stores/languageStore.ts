import { create } from 'zustand';
import { applyLanguage, type Language, type LanguagePreference } from '../i18n';
import { loadLanguagePreference, saveLanguagePreference } from '../i18n/storage';

interface LanguageState {
  preference: LanguagePreference;
  /** The language in use, after resolving 'system'. */
  language: Language;
  hydrate: () => Promise<void>;
  setPreference: (preference: LanguagePreference) => void;
}

export const useLanguageStore = create<LanguageState>((set) => ({
  preference: 'system',
  // Applied at once, so the first screen is already in the phone's language.
  language: applyLanguage('system'),

  hydrate: async () => {
    const preference = await loadLanguagePreference();
    set({ preference, language: applyLanguage(preference) });
  },

  setPreference: (preference) => {
    saveLanguagePreference(preference);
    set({ preference, language: applyLanguage(preference) });
  },
}));

/** Call in every component that shows translated text, so it redraws when the language changes. */
export function useLanguage(): Language {
  return useLanguageStore((s) => s.language);
}
