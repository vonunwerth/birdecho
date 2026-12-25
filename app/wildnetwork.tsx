import { useEffect, useState } from 'react';
import { View, Text, Pressable, ScrollView, Share, Linking, ActivityIndicator, TextInput } from 'react-native';
import { useStationStore } from '../src/stores/stationStore';
import { getWildNetworkDevice, getWildNetworkKey, setWildNetworkDevice, setWildNetworkKey } from '../src/lib/secureStorage';
import StationStatus from '../src/components/StationStatus';
import PhoneShare from '../src/components/PhoneShare';
import type { ShareState } from '../src/lib/phoneShare';
import {
  fetchNear,
  WILDNETWORK_BASE,
  WILDNETWORK_CONTRIBUTE_URL,
  installCommand,
  registerWithWildNetwork,
  wildNetworkSource,
} from '../src/lib/wildnetwork';
import { getBaseInfo } from '../src/lib/baseApi';
import { baseApiUrlFor, isBaseStation } from '../src/lib/baseStation';
import { t } from '../src/i18n';
import { useLanguage } from '../src/stores/languageStore';

type BirdWeatherAnswer = 'unknown' | 'yes' | 'no';

/** Approximate station location, used for Wildlife Network's "near you" lists (5 degree squares). */
function AreaSection() {
  useLanguage();
  const station = useStationStore((s) => s.stations.find((st) => st.id === s.activeStationId) ?? null);
  const setStationLocation = useStationStore((s) => s.setStationLocation);
  const [lat, setLat] = useState(station?.latitude?.toString() ?? '');
  const [lon, setLon] = useState(station?.longitude?.toString() ?? '');
  const [saved, setSaved] = useState(false);
  if (!station || station.connectionType === 'birdweather' || station.connectionType === 'demo') return null;

  const latN = Number(lat), lonN = Number(lon);
  const valid = lat.trim() !== '' && lon.trim() !== '' && Math.abs(latN) <= 90 && Math.abs(lonN) <= 180;
  const input = 'flex-1 rounded-2xl bg-white dark:bg-gray-900 px-4 py-3 text-sm text-gray-900 dark:text-white';

  return (
    <View className="mb-8">
      <Text className="mb-2 ml-1 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">{t('area.title')}</Text>
      <Text className="mb-3 text-sm text-gray-600 dark:text-gray-300">
        {t('area.intro')}
      </Text>
      <Pressable
        className="mb-3 self-start"
        accessibilityRole="button"
        onPress={() =>
          void fetchNear().then((n) => {
            if (n) { setLat(String(n.lat)); setLon(String(n.lon)); setSaved(false); }
          })
        }
      >
        <Text className="text-sm font-semibold text-green-700 dark:text-green-300">{t('area.useApprox')}</Text>
      </Pressable>
      <View className="mb-3 flex-row gap-3">
        <TextInput className={input} placeholder={t('area.latPlaceholder')} keyboardType="numbers-and-punctuation"
          value={lat} onChangeText={(t) => { setLat(t); setSaved(false); }} />
        <TextInput className={input} placeholder={t('area.lonPlaceholder')} keyboardType="numbers-and-punctuation"
          value={lon} onChangeText={(t) => { setLon(t); setSaved(false); }} />
      </View>
      <Pressable
        className={`items-center rounded-2xl py-3.5 active:opacity-75 ${valid ? 'bg-green-700' : 'bg-gray-300'}`}
        disabled={!valid}
        onPress={() => void setStationLocation(station.id, latN, lonN).then(() => setSaved(true))}
      >
        <Text className="text-sm font-semibold text-white">{saved ? t('area.saved') : t('area.save')}</Text>
      </Pressable>
    </View>
  );
}

export default function WildNetworkScreen() {
  useLanguage();
  const station = useStationStore((s) => s.stations.find((st) => st.id === s.activeStationId) ?? null);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [uploadsToBirdWeather, setUploadsToBirdWeather] = useState<BirdWeatherAnswer>('unknown');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [share, setShare] = useState<ShareState | null>(null);

  const linkStationToBase = useStationStore((s) => s.linkStationToBase);
  const isBase = isBaseStation(station);

  // Reuse a key issued earlier for this station so revisiting does not register again. A BirdNET-Go station
  // added by hand may be a Base's own: ask the same host's setup API, and link it so it is not registered twice.
  const stationId = station?.id;
  const probeUrl = station?.connectionType === 'birdnetgo' && !isBase && station.hostUrl ? baseApiUrlFor(station.hostUrl) : null;
  useEffect(() => {
    if (!stationId) return;
    let live = true;
    void (async () => {
      if (probeUrl) {
        const info = await getBaseInfo(probeUrl, 3000).catch(() => null);
        if (info?.model === 'wildnetwork-base' && info.hardwareId) {
          await linkStationToBase(stationId, info.hardwareId);
          return;
        }
      }
      const [k, d] = await Promise.all([getWildNetworkKey(stationId), getWildNetworkDevice(stationId)]);
      if (!live) return;
      setApiKey(k);
      setDeviceId(d);
      setChecked(true);
    })();
    return () => {
      live = false;
    };
  }, [stationId, probeUrl, linkStationToBase]);

  if (station && isBase) {
    return (
      <ScrollView className="flex-1 bg-gray-50 dark:bg-gray-950">
        <View className="px-5 pt-6 pb-10">
          <Text className="mb-2 text-xl font-bold text-gray-900 dark:text-white">{t('settings.baseShares')}</Text>
          <Text className="mb-6 text-sm text-gray-600 dark:text-gray-300">
            {t('share.runsOnBase', { station: station.stationName })}
          </Text>
          <AreaSection />
          <Pressable onPress={() => void Linking.openURL(WILDNETWORK_BASE)}>
            <Text className="text-sm font-medium text-green-700">{t('wn.openMap')}</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  if (!station || !wildNetworkSource(station.connectionType)) {
    return (
      <ScrollView className="flex-1 bg-gray-50 dark:bg-gray-950">
        <View className="px-5 pt-6 pb-10">
          <AreaSection />
          <Text className="text-sm text-gray-500">
            {t('share.onlyPiGo')}
          </Text>
        </View>
      </ScrollView>
    );
  }

  async function registerStation(): Promise<{ apiKey: string; deviceId: string } | null> {
    if (!station || isBaseStation(station)) return null;
    setError(null);
    try {
      const reg = await registerWithWildNetwork(station.stationName, station.connectionType);
      await setWildNetworkKey(station.id, reg.apiKey);
      await setWildNetworkDevice(station.id, reg.deviceId);
      setApiKey(reg.apiKey);
      setDeviceId(reg.deviceId);
      return reg;
    } catch (e) {
      setError(e instanceof Error ? e.message : t('diy.failed'));
      return null;
    }
  }

  async function handleRegister() {
    setBusy(true);
    await registerStation();
    setBusy(false);
  }

  const canPhoneShare = station.connectionType === 'birdnetgo' && !!station.hostUrl;
  const command = apiKey ? installCommand(apiKey, deviceId, station.connectionType, share?.lastTime) : null;
  const phoneShare = canPhoneShare ? (
    <PhoneShare
      stationId={station.id}
      stationName={station.stationName}
      hostUrl={station.hostUrl!}
      apiKey={apiKey}
      deviceId={deviceId}
      register={registerStation}
      onChange={setShare}
    />
  ) : null;

  return (
    <ScrollView className="flex-1 bg-gray-50 dark:bg-gray-950">
      <View className="px-5 pt-6 pb-10">
        <Text className="mb-2 text-xl font-bold text-gray-900 dark:text-white">
          {t('share.title')}
        </Text>
        <Text className="mb-6 text-sm text-gray-600 dark:text-gray-300">
          {t('share.intro')}
        </Text>

        <AreaSection />

        {!checked ? (
          <ActivityIndicator />
        ) : command ? (
          <>
            {phoneShare}
            {canPhoneShare ? (
              <Text className="mb-2 ml-1 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                {t('share.orAroundClock')}
              </Text>
            ) : null}
            <Text className="mb-2 ml-1 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
              {t('share.runOnPi')}
            </Text>
            <Text className="mb-3 text-sm text-gray-600 dark:text-gray-300">
              {t('share.terminal', { station: station.stationName })}
            </Text>
            <View className="mb-3 rounded-2xl bg-white dark:bg-gray-900 p-4">
              <Text selectable className="font-mono text-xs text-gray-800 dark:text-gray-200">
                {command}
              </Text>
            </View>
            <Pressable
              className="mb-3 items-center rounded-2xl bg-green-700 py-3.5 active:opacity-75"
              onPress={() => void Share.share({ message: command })}
            >
              <Text className="text-sm font-semibold text-white">{t('share.shareCommand')}</Text>
            </Pressable>
            <Text className="mb-6 px-1 text-xs text-gray-400">
              {t('share.keyWarning')}
            </Text>
            {deviceId ? <StationStatus deviceId={deviceId} /> : null}
          </>
        ) : (
          <>
            <Text className="mb-2 ml-1 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
              {t('share.askBirdWeather')}
            </Text>
            <View className="mb-4 flex-row rounded-2xl bg-gray-200 dark:bg-gray-800 p-1">
              {(['yes', 'no'] as const).map((a) => (
                <Pressable
                  key={a}
                  className={`flex-1 items-center rounded-xl py-2.5 active:opacity-75 ${
                    uploadsToBirdWeather === a ? 'bg-white dark:bg-gray-600' : ''
                  }`}
                  onPress={() => setUploadsToBirdWeather(a)}
                >
                  <Text
                    className={`text-sm font-medium capitalize ${
                      uploadsToBirdWeather === a ? 'text-gray-900 dark:text-gray-50' : 'text-gray-600 dark:text-gray-300'
                    }`}
                  >
                    {t(`common.${a}`)}
                  </Text>
                </Pressable>
              ))}
            </View>

            {uploadsToBirdWeather === 'yes' && (
              <Text className="mb-6 text-sm text-gray-600 dark:text-gray-300">
                {t('share.alreadyOnMap')}
              </Text>
            )}

            {uploadsToBirdWeather === 'no' && (
              <>
                {phoneShare}
                {canPhoneShare ? (
                  <Text className="mb-2 ml-1 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    {t('share.orInstall')}
                  </Text>
                ) : null}
                <Pressable
                  className="mb-3 items-center rounded-2xl bg-green-700 py-3.5 active:opacity-75"
                  disabled={busy}
                  onPress={() => void handleRegister()}
                >
                  {busy ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text className="text-sm font-semibold text-white">{t('share.getCommand')}</Text>
                  )}
                </Pressable>
                <Text className="mb-6 px-1 text-xs text-gray-400">
                  {t('share.registers', { station: station.stationName })}
                </Text>
              </>
            )}

            {error && <Text className="mb-6 text-sm text-red-600">{error}</Text>}
          </>
        )}

        <Pressable onPress={() => void Linking.openURL(WILDNETWORK_CONTRIBUTE_URL)}>
          <Text className="text-sm font-medium text-green-700">{t('share.fullGuide')}</Text>
        </Pressable>
        <Pressable className="mt-3" onPress={() => void Linking.openURL(WILDNETWORK_BASE)}>
          <Text className="text-sm font-medium text-green-700">{t('wn.openMap')}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}
