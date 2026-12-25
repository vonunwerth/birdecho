import { useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, ActivityIndicator, Alert } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { BASE_HOTSPOT_URL, canJoinHotspot, configureBase, getBaseInfo, hotspotPassword, joinHotspot, leaveHotspot, routeToBase } from '../src/lib/base';
import { getBases, saveBase, type ManagedBase } from '../src/lib/secureStorage';
import { pickSetupCode } from '../src/lib/baseLocation';
import { wifiChangeNote, buildWifiRequest, wifiErrorMessage } from '../src/lib/baseWifi';
import { BaseError } from '../src/lib/baseApi';
import { t } from '../src/i18n';
import { useLanguage } from '../src/stores/languageStore';

const input =
  'mb-3 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-4 py-3.5 text-gray-900 dark:text-gray-50';
const label = 'mb-1 text-sm font-medium text-gray-700 dark:text-gray-300';
const hint = 'mb-4 text-xs text-gray-500 dark:text-gray-400';

/**
 * Change the Wi-Fi of a Base, typically after it was moved: at a new place it cannot find its old Wi-Fi and turns
 * on its own (Wildlife Network-XXXX). This screen reaches it there (joining that Wi-Fi itself where the phone
 * allows it, else the user joins by hand), or at the address the Base page found it at, and sends POST /api/config
 * with only the Wi-Fi. The Base switches over by itself once the phone has left (wildnetwork-base wnnet.py).
 */
export default function BaseWifiScreen() {
  useLanguage();
  const { id, url } = useLocalSearchParams<{ id: string; url?: string }>();
  const [base, setBase] = useState<ManagedBase | null>(null);
  const [ssid, setSsid] = useState('');
  const [psk, setPsk] = useState('');
  const [showPsk, setShowPsk] = useState(false);
  const [code, setCode] = useState('');
  const [askCode, setAskCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ ssid: string; warnings: string[] } | null>(null);
  const autoJoin = canJoinHotspot();

  useEffect(() => {
    void getBases().then((all) => {
      const b = all.find((x) => x.deviceId === id || x.hardwareId === id) ?? null;
      setBase(b);
      if (b && !pickSetupCode(b.setupCode, '').ok) setAskCode(true);
    });
    return () => leaveHotspot();
  }, [id]);

  /** The address this Base answers at now: the one the Base page found, else its own Wi-Fi. */
  async function reach(b: ManagedBase, setupCode: string): Promise<{ url: string; joined: boolean }> {
    const matches = async (u: string, ms: number) => (await getBaseInfo(u, ms).catch(() => null))?.hardwareId === b.hardwareId;
    if (url && (await matches(url, 4000))) return { url, joined: false };
    let joined = false;
    if (autoJoin && b.ssid) {
      setProgress(t('wifi.joining', { ssid: b.ssid }));
      const r = await joinHotspot(b.ssid, setupCode);
      if (r === 'connected') {
        routeToBase(true);
        joined = true;
      }
    }
    setProgress(t('wifi.looking'));
    if (await matches(BASE_HOTSPOT_URL, 10_000)) return { url: BASE_HOTSPOT_URL, joined };
    const other = await getBaseInfo(BASE_HOTSPOT_URL, 3000).catch(() => null);
    if (other) throw new BaseError(t('wifi.otherBase'), 409);
    throw new BaseError(t('base.unreachable'), 0);
  }

  function save() {
    if (!base) return;
    setError(null);
    const req = buildWifiRequest(ssid, psk, base.setupCode, askCode ? code : '');
    if (!req.ok) return setError(req.error);
    const name = req.value.config.wifi!.ssid;
    Alert.alert(t('wifi.confirmTitle'), t('wifi.confirm', { base: base.name, ssid: name, note: wifiChangeNote() }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('nav.changeWifi'),
        onPress: () =>
          void (async () => {
            setBusy(true);
            let joined = false;
            try {
              const at = await reach(base, req.value.code);
              joined = at.joined;
              setProgress(t('wifi.saving'));
              const r = await configureBase(at.url, req.value.code, req.value.config);
              const updated: ManagedBase = { ...base, setupCode: req.value.code };
              await saveBase(updated);
              setBase(updated);
              setPsk('');
              setDone({ ssid: name, warnings: [...(r.warnings ?? []), ...(r.notes ?? [])] });
            } catch (e) {
              const m = wifiErrorMessage(e);
              if (m.askForCode) setAskCode(true);
              setError(m.message);
            } finally {
              // Leaving the Base's Wi-Fi is what lets it switch to the new network.
              if (joined) leaveHotspot();
              setProgress(null);
              setBusy(false);
            }
          })(),
      },
    ]);
  }

  if (!base) {
    return (
      <View className="flex-1 items-center justify-center bg-gray-50 dark:bg-gray-950">
        <ActivityIndicator color="#347F57" />
      </View>
    );
  }

  if (done) {
    return (
      <ScrollView className="flex-1 bg-gray-50 dark:bg-gray-950" contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        <Text className="text-[28px] font-bold text-gray-900 dark:text-gray-50">{t('wifi.saved')}</Text>
        <Text className="mt-3 text-base text-gray-800 dark:text-gray-100">{t('wifi.nowUses', { base: base.name, ssid: done.ssid })}</Text>
        <Text className="mt-2 text-sm text-gray-600 dark:text-gray-300">{wifiChangeNote()}</Text>
        {!autoJoin ? (
          <Text className="mt-2 text-sm text-gray-600 dark:text-gray-300">
            {t('wifi.switchBack', { ssid: base.ssid || t('wifi.theBaseWifi') })}
          </Text>
        ) : null}
        {done.warnings.length > 0 ? (
          <View className="mt-3 rounded-2xl bg-amber-50 dark:bg-amber-950 p-4" accessibilityRole="alert">
            <Text className="text-sm font-semibold text-amber-800 dark:text-amber-300">{t('base.said')}</Text>
            {done.warnings.map((w) => (
              <Text key={w} className="mt-1 text-sm text-amber-800 dark:text-amber-300">{w}</Text>
            ))}
          </View>
        ) : null}
        <Pressable accessibilityRole="button" className="mt-6 items-center rounded-2xl bg-green-700 py-3.5 active:opacity-75" onPress={() => router.back()}>
          <Text className="text-base font-semibold text-white">{t('common.done')}</Text>
        </Pressable>
      </ScrollView>
    );
  }

  const savedCode = pickSetupCode(base.setupCode, askCode ? code : '');
  return (
    <ScrollView className="flex-1 bg-gray-50 dark:bg-gray-950" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      <Text className="text-[28px] font-bold text-gray-900 dark:text-gray-50">{t('nav.changeWifi')}</Text>
      <Text className="mt-1 mb-4 text-sm text-gray-600 dark:text-gray-300">{t('wifi.for', { base: base.name })}</Text>

      <View className="mb-5 rounded-2xl bg-white dark:bg-gray-900 px-4 py-3">
        <Text className="text-sm text-gray-700 dark:text-gray-200">
          {t('wifi.ownWifi', { ssid: base.ssid || 'Wildlife Network-…' })}
        </Text>
        {autoJoin ? (
          <Text className="mt-2 text-sm text-gray-700 dark:text-gray-200">{t('wifi.autoJoin')}</Text>
        ) : (
          <Text className="mt-2 text-sm text-gray-700 dark:text-gray-200">
            {t('wifi.joinFirst', { ssid: base.ssid || t('wifi.theBaseWifi') })}
            {savedCode.ok ? <>{` ${t('wifi.passwordIs')} `}<Text className="font-semibold">{hotspotPassword(savedCode.value)}</Text></> : null}
          </Text>
        )}
      </View>

      <Text className={label}>{t('wifi.newName')}</Text>
      <TextInput className={input} value={ssid} onChangeText={setSsid} placeholder={t('common.networkName')} autoCapitalize="none" autoCorrect={false} accessibilityLabel={t('wifi.newName')} />
      <Text className={label}>{t('wifi.password')}</Text>
      <TextInput
        className={input}
        value={psk}
        onChangeText={setPsk}
        placeholder={t('common.password')}
        secureTextEntry={!showPsk}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={t('wifi.password')}
      />
      <Pressable accessibilityRole="button" className="-mt-1 mb-3 self-start" onPress={() => setShowPsk((v) => !v)}>
        <Text className="text-sm font-semibold text-green-700 dark:text-green-300">{showPsk ? t('wifi.hide') : t('wifi.show')}</Text>
      </Pressable>
      <Text className={hint}>{t('wifi.hint')}</Text>

      {askCode ? (
        <>
          <Text className={label}>{t('common.setupCode')}</Text>
          <TextInput className={input} value={code} onChangeText={setCode} placeholder="ABCD EFGH" autoCapitalize="characters" autoCorrect={false} maxLength={11} />
          <Text className={hint}>{t('base.codeOnLabelHint')}</Text>
        </>
      ) : null}

      {error ? <Text className="mb-3 text-sm text-red-600">{error}</Text> : null}
      {progress ? <Text className="mb-3 text-sm text-gray-600 dark:text-gray-300">{progress}</Text> : null}
      <Pressable
        accessibilityRole="button"
        className={`mt-2 items-center rounded-2xl py-3.5 active:opacity-75 ${busy ? 'bg-gray-300 dark:bg-gray-700' : 'bg-green-700'}`}
        disabled={busy}
        onPress={save}
      >
        {busy ? <ActivityIndicator color="#fff" /> : <Text className="text-base font-semibold text-white">{t('common.save')}</Text>}
      </Pressable>
    </ScrollView>
  );
}
