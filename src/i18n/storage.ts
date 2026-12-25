import * as SecureStore from 'expo-secure-store';
import { LANGUAGES, type LanguagePreference } from './index';

const STORAGE_KEY = 'language';

/** The saved choice, 'system' when there is none. Safe to use from the headless widget task. */
export async function loadLanguagePreference(): Promise<LanguagePreference> {
  const stored = await SecureStore.getItemAsync(STORAGE_KEY).catch(() => null);
  return LANGUAGES.find((l) => l === stored) ?? 'system';
}

export function saveLanguagePreference(preference: LanguagePreference): void {
  SecureStore.setItemAsync(STORAGE_KEY, preference).catch(() => {});
}
