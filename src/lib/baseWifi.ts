/**
 * Changing the Wi-Fi of a Wildlife Network Base, for example after it was moved: checking what was typed and
 * building the POST /api/config request. The Base keeps one home Wi-Fi network: the new one replaces the old one
 * (wildnetwork-base wnnet.save_uplink). Pure, so it runs under the Node test runner.
 */
import { BaseError, type BaseConfig } from './baseApi';
import { pickSetupCode, type Parsed } from './baseLocation';
import { t } from '../i18n';

/** Same limits as the Base (wnbase.py POST /api/config): name 1 to 32 bytes, password 8 to 63 plain characters. */
export function parseWifi(ssid: string, psk: string): Parsed<{ ssid: string; psk: string }> {
  const name = ssid.trim();
  const bytes = new TextEncoder().encode(name).length;
  if (!name) return { ok: false, error: t('wifi.enterName') };
  if (bytes > 32) return { ok: false, error: t('wifi.nameLong') };
  if (!psk) return { ok: false, error: t('wifi.enterPassword') };
  if (psk.length < 8 || psk.length > 63) return { ok: false, error: t('wifi.passwordLength') };
  if (!/^[\x20-\x7e]+$/.test(psk)) return { ok: false, error: t('wifi.passwordChars') };
  return { ok: true, value: { ssid: name, psk } };
}

export interface WifiRequest {
  code: string;
  config: Pick<BaseConfig, 'wifi'>;
}

/** The setup code and body for POST /api/config: only the Wi-Fi, so nothing else on the Base changes. */
export function buildWifiRequest(ssid: string, psk: string, savedCode: string | null | undefined, typedCode: string): Parsed<WifiRequest> {
  const wifi = parseWifi(ssid, psk);
  if (!wifi.ok) return wifi;
  const code = pickSetupCode(savedCode, typedCode);
  if (!code.ok) return code;
  return { ok: true, value: { code: code.value, config: { wifi: wifi.value } } };
}

/** How the Base moves to the new network (wnnet.py: retry every 5 minutes while no phone is on its Wi-Fi). */
export const wifiChangeNote = () => t('wifi.note');

/** What to tell the user when saving failed, and whether to ask for the setup code. */
export function wifiErrorMessage(e: unknown): { message: string; askForCode: boolean } {
  if (e instanceof BaseError) {
    if (e.status === 403) return { message: t('location.badCodeSd'), askForCode: true };
    if (e.status === 0) {
      return {
        message: t('wifi.unreachable'),
        askForCode: false,
      };
    }
    return { message: e.message, askForCode: false };
  }
  return { message: e instanceof Error ? e.message : t('common.wentWrong'), askForCode: false };
}
