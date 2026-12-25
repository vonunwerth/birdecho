import { useState } from 'react';
import { View, Text, TextInput, Pressable, ActivityIndicator, ScrollView, Linking } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { WILDNETWORK_BASE } from '../src/lib/wildnetwork';
import { useStationStore } from '../src/stores/stationStore';
import { fetchStation } from '../src/api/station';
import { pingBirdNetGo } from '../src/api/adapters/birdnetgo';
import { getBaseInfo } from '../src/lib/baseApi';
import { baseApiUrlFor } from '../src/lib/baseStation';
import { pingBirdNetPi } from '../src/api/adapters/birdnetpi';
import { t } from '../src/i18n';
import { useLanguage } from '../src/stores/languageStore';

type Mode = 'birdweather' | 'birdnetgo' | 'birdnetpi';

const MODES: Mode[] = ['birdweather', 'birdnetgo', 'birdnetpi'];

export default function ConnectScreen() {
  useLanguage();
  // Opened from the "What do you have?" chooser with ?type=..., the type is fixed and the toggle hidden.
  const { type } = useLocalSearchParams<{ type?: string }>();
  const fixedMode = MODES.includes(type as Mode) ? (type as Mode) : null;
  const [mode, setMode] = useState<Mode>(fixedMode ?? 'birdweather');
  // A name the user recognises; without it a station would show as its raw address.
  const [name, setName] = useState('');

  // BirdWeather fields
  const [token, setTokenValue] = useState('');
  const [stationId, setStationId] = useState('');

  // BirdNET-Go / BirdNET-Pi direct fields (both just need a host URL)
  const [hostUrl, setHostUrl] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stations = useStationStore((s) => s.stations);
  const connectBirdWeather = useStationStore((s) => s.connectBirdWeather);
  const connectBirdNetGo = useStationStore((s) => s.connectBirdNetGo);
  const connectBirdNetPi = useStationStore((s) => s.connectBirdNetPi);
  const connectDemo = useStationStore((s) => s.connectDemo);

  const isFirstStation = stations.length === 0;

  // After a successful connection: go to the feed if this is the first station;
  // otherwise go back to wherever the user came from (typically Settings).
  function onConnected() {
    if (isFirstStation) {
      router.replace('/(tabs)');
    } else {
      router.back();
    }
  }

  function validateBirdWeather(): string | null {
    if (!token.trim()) return t('connect.tokenRequired');
    if (!stationId.trim()) return t('connect.idRequired');
    if (!/^\d+$/.test(stationId.trim())) return t('connect.idNumber');
    return null;
  }

  function validateHostUrl(): string | null {
    const url = hostUrl.trim();
    if (!url) return t('connect.urlRequired');
    if (!/^https?:\/\/.+/.test(url)) return t('connect.urlScheme');
    return null;
  }

  async function handleConnectBirdWeather() {
    const validationError = validateBirdWeather();
    if (validationError) { setError(validationError); return; }
    setLoading(true);
    setError(null);
    try {
      const station = await fetchStation(stationId.trim(), token.trim());
      await connectBirdWeather(
        token.trim(),
        stationId.trim(),
        station.name,
        station.timezone,
        station.latitude,
        station.longitude,
      );
      onConnected();
    } catch (e) {
      if (e instanceof Error) {
        if (/API error 40[13]/.test(e.message)) {
          setError(t('connect.badToken'));
        } else if (/API error 404/.test(e.message)) {
          setError(t('connect.notFound'));
        } else if (e.message.startsWith('API error')) {
          setError(t('connect.serverError'));
        } else {
          setError(t('connect.networkError'));
        }
      } else {
        setError(t('connect.failed'));
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleConnectBirdNetGo() {
    const validationError = validateHostUrl();
    if (validationError) { setError(validationError); return; }
    setLoading(true);
    setError(null);
    try {
      const nodeName = await pingBirdNetGo(hostUrl.trim());
      // BirdNET-Go on a Wildlife Network Base: link it, so the app never offers to share it a second time.
      const api = baseApiUrlFor(hostUrl.trim());
      const info = api ? await getBaseInfo(api, 3000).catch(() => null) : null;
      const baseId = info?.model === 'wildnetwork-base' ? info.hardwareId : undefined;
      await connectBirdNetGo(hostUrl.trim(), name.trim() || info?.name || nodeName || t('connect.goName'), baseId);
      onConnected();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t('connect.goUnreachable'),
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleTryDemo() {
    setLoading(true);
    setError(null);
    try {
      await connectDemo();
      onConnected();
    } catch {
      setError(t('connect.demoFailed'));
    } finally {
      setLoading(false);
    }
  }

  async function handleConnectBirdNetPi() {
    const validationError = validateHostUrl();
    if (validationError) { setError(validationError); return; }
    setLoading(true);
    setError(null);
    try {
      await pingBirdNetPi(hostUrl.trim());
      await connectBirdNetPi(hostUrl.trim(), name.trim() || t('connect.piName'));
      onConnected();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t('connect.piUnreachable'),
      );
    } finally {
      setLoading(false);
    }
  }

  const handleConnect =
    mode === 'birdweather'
      ? handleConnectBirdWeather
      : mode === 'birdnetgo'
        ? handleConnectBirdNetGo
        : handleConnectBirdNetPi;

  const canSubmit =
    mode === 'birdweather' ? !!(token.trim() && stationId.trim()) : !!hostUrl.trim();

  return (
    <ScrollView
      className="flex-1 bg-gray-50 dark:bg-gray-950"
      contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 40, paddingBottom: 32 }}
    >
      <Text className="mb-6 text-[28px] font-bold text-gray-900 dark:text-gray-50">
        {fixedMode
          ? t('connect.connectYour', { device: fixedMode === 'birdweather' ? t('onboarding.birdweather') : fixedMode === 'birdnetgo' ? 'BirdNET-Go' : 'BirdNET-Pi' })
          : isFirstStation ? t('common.connectYourStation') : t('connect.addStation')}
      </Text>

      {/* Mode toggle (three options), hidden when the chooser already picked one */}
      {fixedMode ? null : <View className="mb-8 flex-row rounded-2xl bg-gray-200 dark:bg-gray-800 p-1">
        {(['birdweather', 'birdnetgo', 'birdnetpi'] as Mode[]).map((m) => {
          const label =
            m === 'birdweather' ? 'BirdWeather' : m === 'birdnetgo' ? 'BirdNET-Go' : 'BirdNET-Pi';
          const active = mode === m;
          return (
            <Pressable
              key={m}
              className={`flex-1 py-2.5 items-center rounded-xl ${active ? 'bg-white dark:bg-gray-600' : ''}`}
              onPress={() => {
                setMode(m);
                setError(null);
              }}
            >
              <Text
                className={`text-xs font-semibold ${active ? 'text-gray-900 dark:text-gray-50' : 'text-gray-600 dark:text-gray-300'}`}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>}

      {mode === 'birdweather' ? (
        <>
          <Text className="mb-1 text-sm font-medium text-gray-700 dark:text-gray-300">{t('connect.token')}</Text>
          <TextInput
            className="mb-4 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-4 py-3.5 text-gray-900 dark:text-gray-50"
            value={token}
            onChangeText={setTokenValue}
            placeholder={t('connect.tokenPlaceholder')}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
          />

          <Text className="mb-1 text-sm font-medium text-gray-700 dark:text-gray-300">{t('connect.stationId')}</Text>
          <TextInput
            className="mb-2 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-4 py-3.5 text-gray-900 dark:text-gray-50"
            value={stationId}
            onChangeText={setStationId}
            placeholder={t('connect.idPlaceholder')}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="numeric"
          />
          <Text className="mb-6 text-xs text-gray-400">
            {t('connect.tokenHint')}
          </Text>
          <View className="mb-6 rounded-2xl bg-white dark:bg-gray-900 p-4">
            <Text className="text-sm text-gray-700 dark:text-gray-200">
              {t('connect.alreadyOnMap')}
            </Text>
            <Pressable className="mt-2" accessibilityRole="link" onPress={() => void Linking.openURL(`${WILDNETWORK_BASE}/stations/join`)}>
              <Text className="text-sm font-semibold text-green-700 dark:text-green-300">
                {t('connect.showByName')}
              </Text>
            </Pressable>
          </View>
        </>
      ) : (
        <>
          <Text className="mb-1 text-sm font-medium text-gray-700 dark:text-gray-300">{t('connect.stationName')}</Text>
          <TextInput
            className="mb-4 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-4 py-3.5 text-gray-900 dark:text-gray-50"
            value={name}
            onChangeText={setName}
            placeholder={mode === 'birdnetgo' ? t('connect.goNamePlaceholder') : t('connect.piNamePlaceholder')}
            maxLength={60}
          />
          <Text className="mb-1 text-sm font-medium text-gray-700 dark:text-gray-300">
            {mode === 'birdnetgo' ? t('connect.goUrl') : t('connect.piUrl')}
          </Text>
          <TextInput
            className="mb-2 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-4 py-3.5 text-gray-900 dark:text-gray-50"
            value={hostUrl}
            onChangeText={setHostUrl}
            placeholder={
              mode === 'birdnetgo' ? 'http://192.168.1.100:8080' : 'http://birdnetpi.local'
            }
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          <Text className="mb-6 text-xs text-gray-400">
            {mode === 'birdnetgo'
              ? t('connect.goUrlHint')
              : t('connect.piUrlHint')}
          </Text>
        </>
      )}

      {error ? <Text className="mb-4 text-sm text-red-600">{error}</Text> : null}

      <Pressable
        className="items-center rounded-2xl bg-green-700 py-3.5 active:opacity-75 disabled:opacity-50"
        onPress={handleConnect}
        disabled={loading || !canSubmit}
      >
        {loading ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text className="text-base font-semibold text-white">{t('connect.connect')}</Text>
        )}
      </Pressable>

      {/* Demo: lets anyone explore the app with sample data, no station,
          account, token, or network required. The chooser has its own "Nothing yet". */}
      {fixedMode ? null : <>
      <View className="my-6 flex-row items-center">
        <View className="h-px flex-1 bg-gray-200 dark:bg-gray-800" />
        <Text className="mx-3 text-xs text-gray-400">{t('connect.or')}</Text>
        <View className="h-px flex-1 bg-gray-200 dark:bg-gray-800" />
      </View>

      <Pressable
        className="items-center rounded-2xl border border-green-700 dark:border-green-400 py-3.5 active:opacity-75 disabled:opacity-50"
        onPress={handleTryDemo}
        disabled={loading}
      >
        <Text className="text-base font-semibold text-green-700 dark:text-green-300">{t('connect.tryDemo')}</Text>
      </Pressable>
      <Text className="mt-2 text-center text-xs text-gray-400">
        {t('connect.demoHint')}
      </Text>
      </>}
    </ScrollView>
  );
}
