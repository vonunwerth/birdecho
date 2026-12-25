import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, ScrollView, ActivityIndicator, Alert, Linking } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { getBaseDeployments, getBases, removeBase, saveBase, type ManagedBase } from '../../src/lib/secureStorage';
import { deploymentFromInfo } from '../../src/lib/remoteFeed';
import {
  MY_STATIONS_URL,
  PAUSE_CHOICES,
  fetchDeviceSettings,
  isPaused,
  pauseLabel,
  pauseUntil,
  requestManageLink,
  sendAlertPause,
  stationPageUrl,
  type PauseChoice,
} from '../../src/lib/baseAlerts';
import { BASE_HOTSPOT_URL, getBaseInfo, getBaseStatus, joinHotspot, leaveHotspot, routeToBase } from '../../src/lib/base';
import { WILDNETWORK_BASE } from '../../src/lib/wildnetwork';
import { useStationStore } from '../../src/stores/stationStore';
import CollectDetections from '../../src/components/CollectDetections';
import { connectBase, findBase, prepareBluetooth } from '../../src/lib/baseBle';
import { bluetoothTransport } from '../../src/lib/baseTransport';
import { baseApiUrlFor } from '../../src/lib/baseStation';
import {
  ago,
  fetchDeviceHealth,
  formatSignal,
  formatUptime,
  healthFromLocal,
  healthFromReport,
  isTestBase,
  micWarning,
  staleReport,
  type BaseHealth,
} from '../../src/lib/baseHealth';
import { t } from '../../src/i18n';
import { useLanguage } from '../../src/stores/languageStore';

interface CloudDevice {
  id: string;
  lastReport: string | null;
  battery: { percent?: number; charging?: boolean } | null;
  storage: { freeMb?: number; totalMb?: number } | null;
  temperatureC: number | null;
  queue: { pending?: number } | null;
}

function Line({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return (
    <View className="flex-row justify-between py-2 border-b border-gray-100 dark:border-gray-800">
      <Text className="text-sm text-gray-600 dark:text-gray-300">{k}</Text>
      <Text className={`ml-3 flex-shrink text-right text-sm font-medium ${warn ? 'text-red-600 dark:text-red-300' : 'text-gray-900 dark:text-gray-50'}`}>{v}</Text>
    </View>
  );
}

function Health({ h }: { h: BaseHealth }) {
  useLanguage();
  const st = h.storage;
  const warning = micWarning(h);
  return (
    <>
      {warning ? (
        <View className="mb-2 rounded-2xl bg-red-50 dark:bg-red-950 p-4" accessibilityRole="alert">
          <Text className="text-sm font-semibold text-red-700 dark:text-red-300">{t('health.micInactive')}</Text>
          <Text className="mt-1 text-sm text-red-700 dark:text-red-300">{warning}</Text>
        </View>
      ) : null}
      <View className="rounded-2xl bg-white dark:bg-gray-900 px-4 py-2">
        <Line k={t('health.microphone')} v={h.micActive == null ? t('common.notReported') : h.micActive ? t('health.active') : t('health.inactive')} warn={h.micActive === false} />
        <Line k={t('health.lastDetection')} v={h.lastDetectionAt ? ago(h.lastDetectionAt) : t('common.notReported')} />
        <Line k={t('health.temperature')} v={h.temperatureC != null ? `${h.temperatureC} °C` : t('common.notReported')} />
        <Line k={t('health.runningFor')} v={formatUptime(h.uptimeSeconds)} />
        <Line k={t('health.network')} v={formatSignal(h.networkType, h.signal)} />
        <Line k={t('health.waitingUpload')} v={h.queuePending != null ? t('common.detections', { count: h.queuePending }) : t('common.notReported')} />
        <Line k={t('health.freeStorage')} v={st?.freeMb != null ? t('health.storageValue', { free: (st.freeMb / 1000).toFixed(1), total: ((st.totalMb ?? 0) / 1000).toFixed(1) }) : t('common.notReported')} />
        {h.battery?.percent != null ? <Line k={t('health.battery')} v={`${h.battery.percent}%${h.battery.charging ? `, ${t('health.charging')}` : ''}`} /> : null}
      </View>
    </>
  );
}

function fromCloudDevice(d: CloudDevice): BaseHealth {
  return {
    ...healthFromLocal({}),
    at: d.lastReport,
    temperatureC: d.temperatureC,
    queuePending: d.queue?.pending ?? null,
    storage: d.storage,
    battery: d.battery,
  };
}

/**
 * Opens "My stations" on wlnw.org in the phone's browser with this Base already added, so the owner can check it and
 * change its settings from any browser later without finding the device key.
 */
function ManageFromAnywhere({ apiKey }: { apiKey: string }) {
  useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setBusy(true);
    setError(null);
    const r = await requestManageLink(apiKey);
    setBusy(false);
    if (r.ok) await Linking.openURL(r.url);
    else setError(r.error);
  };
  return (
    <View className="ml-1 mt-1">
      <Text className="text-sm text-gray-600 dark:text-gray-300">
        {t('manage.intro')}
      </Text>
      <Pressable
        accessibilityRole="button"
        className="mt-2 items-center rounded-2xl border border-green-700 dark:border-green-400 py-3 active:opacity-75"
        disabled={busy}
        onPress={() => void open()}
      >
        {busy ? (
          <ActivityIndicator color="#347F57" />
        ) : (
          <Text className="text-base font-semibold text-green-700 dark:text-green-300">{t('manage.button')}</Text>
        )}
      </Pressable>
      {error ? <Text className="mt-2 text-sm text-amber-700 dark:text-amber-300">{error}</Text> : null}
    </View>
  );
}

/** Pause the health emails for a Base this phone set up (it holds the Base's key). Over the internet, not the Base. */
function AlertsPause({ base, onBaseChange }: { base: ManagedBase; onBaseChange: (b: ManagedBase) => void }) {
  useLanguage();
  const [sending, setSending] = useState<PauseChoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const paused = isPaused(base.alertsPausedUntil);

  const send = async (choice: PauseChoice) => {
    setSending(choice);
    setError(null);
    const r = await sendAlertPause(base.deviceId, base.apiKey, pauseUntil(choice));
    if (r.ok) {
      const next = { ...base, alertsPausedUntil: r.until };
      await saveBase(next);
      onBaseChange(next);
    } else {
      setError(r.error);
    }
    setSending(null);
  };

  const button = (choice: PauseChoice, label: string, primary = false) => (
    <Pressable
      key={choice}
      accessibilityRole="button"
      className={`mt-2 items-center rounded-2xl py-3 active:opacity-75 ${primary ? 'bg-green-700' : 'border border-green-700 dark:border-green-400'}`}
      disabled={sending != null}
      onPress={() => void send(choice)}
    >
      {sending === choice ? (
        <ActivityIndicator color={primary ? '#fff' : '#347F57'} />
      ) : (
        <Text className={`text-base font-semibold ${primary ? 'text-white' : 'text-green-700 dark:text-green-300'}`}>{label}</Text>
      )}
    </Pressable>
  );

  return (
    <>
      <Text className="ml-1 text-sm text-gray-700 dark:text-gray-200">{pauseLabel(base.alertsPausedUntil)}</Text>
      <Text className="mt-1 ml-1 text-xs text-gray-500 dark:text-gray-400">
        {t('alerts.hint')}
      </Text>
      {error ? <Text className="mt-2 ml-1 text-sm text-red-600 dark:text-red-300">{error}</Text> : null}
      {paused ? button('resume', t('alerts.resume'), true) : null}
      <Text className="mt-3 ml-1 text-xs font-semibold text-gray-500 dark:text-gray-400">{paused ? t('alerts.orPauseFor') : t('alerts.pauseFor')}</Text>
      {PAUSE_CHOICES.map((c) => button(c.choice, c.label))}
    </>
  );
}

const heading = 'mt-6 mb-2 ml-1 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400';

/**
 * Base health (BASE-FIELD-APP.md flow 2). From the Base itself when the phone can reach it (its home network
 * address, or its hotspot on request), and from Wildlife Network: the device's own health reports when this
 * phone holds the Base's device key, else the public device list.
 */
export default function BaseScreen() {
  useLanguage();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [base, setBase] = useState<ManagedBase | null>(null);
  const [cloud, setCloud] = useState<{ health: BaseHealth | null; history: number; full: boolean } | undefined>(undefined);
  const [local, setLocal] = useState<{ health: BaseHealth; test: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [remembered, setRemembered] = useState<string | null>(null);
  const [infoDeployment, setInfoDeployment] = useState<string | null>(null);
  const [cloudTest, setCloudTest] = useState<boolean | null>(null);
  // The Base's own BirdNET-Go station gives its home network address when none was saved at setup.
  const stationHost = useStationStore((s) => s.stations.find((st) => base && st.baseId === base.hardwareId)?.hostUrl);

  const renameBaseStations = useStationStore((s) => s.renameBaseStations);
  /** The Base reports its name in /api/info: a name changed on the Base replaces the one saved here. */
  const adoptName = useCallback(
    async (info: { hardwareId?: string; name?: string | null } | null | undefined) => {
      const name = info?.name?.trim();
      if (!base || !name || info?.hardwareId !== base.hardwareId || name === base.name) return;
      const next = { ...base, name };
      await saveBase(next);
      setBase(next);
      await renameBaseStations(base.hardwareId, name);
    },
    [base, renameBaseStations],
  );
  // The network probe below reads it through a ref, so saving a new name does not probe again.
  const adoptNameRef = useRef(adoptName);
  adoptNameRef.current = adoptName;

  useEffect(() => () => leaveHotspot(), []);
  // Reloaded on focus, so a location changed on the next screen shows here.
  useFocusEffect(
    useCallback(() => {
      void getBases().then(async (all) => {
        const found = all.find((b) => b.deviceId === id || b.hardwareId === id) ?? null;
        setBase(found);
        if (found) setRemembered((await getBaseDeployments())[found.hardwareId] ?? null);
      });
    }, [id]),
  );

  // Wildlife Network: the detailed health endpoint needs this Base's device key, which the phone only holds when
  // it registered the Base itself. Otherwise the public list, which has the last report time and a few fields.
  useEffect(() => {
    if (!base) return;
    let live = true;
    void (async () => {
      const full = base.deviceId && base.apiKey ? await fetchDeviceHealth(base.deviceId, base.apiKey) : null;
      if (full) {
        if (live) setCloud({ health: healthFromReport(full.latest), history: full.history.length, full: true });
        return;
      }
      const dev = await fetch(`${WILDNETWORK_BASE}/api/v1/devices`)
        .then((r) => r.json() as Promise<{ devices?: CloudDevice[] }>)
        .then((j) => j.devices?.find((d) => d.id === (base.deviceId || id)) ?? null)
        .catch(() => null);
      if (live) setCloud({ health: dev ? fromCloudDevice(dev) : null, history: 0, full: false });
    })();
    return () => {
      live = false;
    };
  }, [base, id]);

  // Test mode and the alert pause as Wildlife Network has them (needs the Base's key). Keeps what this phone last
  // sent when the server does not report the pause.
  const deviceId = base?.deviceId;
  const apiKey = base?.apiKey;
  useEffect(() => {
    if (!deviceId || !apiKey) return;
    let live = true;
    void fetchDeviceSettings(deviceId, apiKey).then(async (s) => {
      if (!live || !s) return;
      setCloudTest(s.test);
      if (s.alertsPausedUntil === undefined) return;
      const all = await getBases();
      const cur = all.find((b) => b.deviceId === deviceId);
      if (!live || !cur || (cur.alertsPausedUntil ?? null) === s.alertsPausedUntil) return;
      const next = { ...cur, alertsPausedUntil: s.alertsPausedUntil };
      await saveBase(next);
      if (live) setBase(next);
    });
    return () => {
      live = false;
    };
  }, [deviceId, apiKey]);

  // Straight from the Base when it is on the same network as the phone.
  // Also the address it answers at right now (home network, or its own Wi-Fi when the phone is joined to it),
  // which settings changes such as the location need.
  const lanUrl = base?.address ?? (stationHost ? baseApiUrlFor(stationHost) : null);
  const hardwareId = base?.hardwareId;
  const [reachUrl, setReachUrl] = useState<string | null | undefined>(undefined);
  const [probeRun, setProbeRun] = useState(0);
  useEffect(() => {
    if (!hardwareId) return;
    let live = true;
    setReachUrl(undefined);
    void (async () => {
      for (const url of lanUrl ? [lanUrl, BASE_HOTSPOT_URL] : [BASE_HOTSPOT_URL]) {
        const info = await getBaseInfo(url, 3000).catch(() => null);
        if (!live) return;
        if (info?.hardwareId === hardwareId) {
          setLocal({ health: healthFromLocal(info), test: isTestBase(info) });
          setInfoDeployment(deploymentFromInfo(info, hardwareId));
          void adoptNameRef.current(info);
          setReachUrl(url);
          return;
        }
      }
      setReachUrl(null);
    })();
    return () => {
      live = false;
    };
  }, [hardwareId, lanUrl, probeRun]);

  const checkLocally = useCallback(async () => {
    if (!base) return;
    setBusy(true);
    setError(null);
    try {
      const r = base.ssid ? await joinHotspot(base.ssid, base.setupCode) : 'unsupported';
      if (r === 'connected') routeToBase(true);
      const [info, status] = await Promise.all([getBaseInfo(BASE_HOTSPOT_URL).catch(() => null), getBaseStatus(BASE_HOTSPOT_URL)]);
      setLocal({ health: healthFromLocal(info, status), test: isTestBase(info) });
      if (info) setInfoDeployment(deploymentFromInfo(info, base.hardwareId));
      await adoptName(info);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('base.unreachable'));
    } finally {
      leaveHotspot();
      setBusy(false);
    }
  }, [base, adoptName]);

  /** The same check over Bluetooth: no change of Wi-Fi. Needs the setup code this phone already holds. */
  const checkBluetooth = async () => {
    if (!base) return;
    setBusy(true);
    setError(null);
    try {
      if (!base.setupCode) throw new Error(t('base.otherSoftwareNoCode'));
      const ready = await prepareBluetooth();
      if (ready !== 'ready') {
        throw new Error(
          ready === 'denied'
            ? t('base.bleDenied')
            : ready === 'off'
              ? t('base.bleOff')
              : t('base.bleUnsupported'),
        );
      }
      const device = await findBase(base.hardwareId);
      if (!device) throw new Error(t('base.bleNotFound'));
      const transport = bluetoothTransport(await connectBase(device, base.setupCode));
      try {
        const [info, status] = await Promise.all([transport.info(), transport.status().catch(() => undefined)]);
        setLocal({ health: healthFromLocal(info, status), test: isTestBase(info) });
        setInfoDeployment(deploymentFromInfo(info, base.hardwareId));
        await adoptName(info);
      } finally {
        await transport.close();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t('base.bleFailed'));
    } finally {
      setBusy(false);
    }
  };

  if (!base) {
    return (
      <View className="flex-1 items-center justify-center bg-gray-50 dark:bg-gray-950">
        <ActivityIndicator color="#347F57" />
      </View>
    );
  }

  // Test stations have no public page.
  const isTest = local?.test === true || cloudTest === true;
  const deployment = base.deploymentId ?? remembered ?? infoDeployment;
  const publicPage = deployment && !isTest ? stationPageUrl(deployment) : null;

  return (
    <ScrollView className="flex-1 bg-gray-50 dark:bg-gray-950" contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
      <Text className="text-[28px] font-bold text-gray-900 dark:text-gray-50">{base.name}</Text>
      <Text className="mb-2 text-xs text-gray-500 dark:text-gray-400">{base.ssid || base.hardwareId}</Text>
      {local?.test ? (
        <View className="mb-2 self-start rounded-full bg-amber-100 dark:bg-amber-900 px-3 py-1">
          <Text className="text-xs font-semibold text-amber-800 dark:text-amber-200">{t('base.testStation')}</Text>
        </View>
      ) : null}

      <Text className={heading}>{t('base.lastReport')}</Text>
      {cloud === undefined ? (
        <ActivityIndicator className="my-4" color="#347F57" />
      ) : cloud.health ? (
        <>
          <Text className="mb-2 ml-1 text-sm text-gray-700 dark:text-gray-200">
            {ago(cloud.health.at)}
            {cloud.full && cloud.history > 1 ? ` · ${t('base.reportsKept', { count: cloud.history })}` : ''}
          </Text>
          {staleReport(cloud.health.at) ? (
            <View className="mb-2 rounded-2xl bg-amber-50 dark:bg-amber-950 p-4" accessibilityRole="alert">
              <Text className="text-sm text-amber-800 dark:text-amber-300">
                {t('base.stale', { duration: staleReport(cloud.health.at)! })}
              </Text>
            </View>
          ) : null}
          <Health h={cloud.health} />
          {!cloud.full ? (
            <Text className="mt-2 ml-1 text-xs text-gray-500 dark:text-gray-400">
              {t('base.needsKey')}
            </Text>
          ) : null}
        </>
      ) : (
        <Text className="mb-2 ml-1 text-sm text-gray-600 dark:text-gray-300">
          {t('base.noReport')}
        </Text>
      )}

      <Text className={heading}>{t('base.straight')}</Text>
      {local ? <Health h={local.health} /> : null}
      {error ? <Text className="my-2 text-sm text-red-600">{error}</Text> : null}
      <Pressable accessibilityRole="button" className="mt-2 items-center rounded-2xl bg-green-700 py-3.5 active:opacity-75" disabled={busy} onPress={() => void checkLocally()}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text className="text-base font-semibold text-white">{t('base.checkWifi')}</Text>}
      </Pressable>
      <Pressable accessibilityRole="button" className="mt-2 items-center rounded-2xl border border-green-700 py-3 active:opacity-75" disabled={busy} onPress={() => void checkBluetooth()}>
        <Text className="text-base font-semibold text-green-700 dark:text-green-300">{t('base.checkBluetooth')}</Text>
      </Pressable>
      <Text className="mt-2 text-xs text-gray-500 dark:text-gray-400">
        {lanUrl ? t('base.checkHintLan') : t('base.checkHint')}{' '}
        {t('base.bleHint')}
      </Text>

      <Text className={heading}>{t('base.nameAndLocation')}</Text>
      {reachUrl === undefined ? (
        <ActivityIndicator className="my-2 self-start" color="#347F57" />
      ) : reachUrl ? (
        <View className="flex-row gap-3">
          <Pressable
            accessibilityRole="button"
            className="flex-1 items-center rounded-2xl border border-green-700 dark:border-green-400 py-3.5 active:opacity-75"
            onPress={() => router.push({ pathname: '/base-name', params: { id: base.hardwareId, url: reachUrl } })}
          >
            <Text className="text-base font-semibold text-green-700 dark:text-green-300">{t('nav.changeName')}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            className="flex-1 items-center rounded-2xl border border-green-700 dark:border-green-400 py-3.5 active:opacity-75"
            onPress={() => router.push({ pathname: '/base-location', params: { id: base.hardwareId, url: reachUrl } })}
          >
            <Text className="text-base font-semibold text-green-700 dark:text-green-300">{t('nav.changeLocation')}</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <Text className="ml-1 text-sm text-gray-600 dark:text-gray-300">
            {t('base.toRename')}
          </Text>
          <Pressable accessibilityRole="button" className="mt-2 ml-1 self-start" onPress={() => setProbeRun((n) => n + 1)}>
            <Text className="text-sm font-semibold text-green-700 dark:text-green-300">{t('base.checkAgain')}</Text>
          </Pressable>
        </>
      )}

      <Text className={heading}>{t('base.wifi')}</Text>
      <Pressable
        accessibilityRole="button"
        className="items-center rounded-2xl border border-green-700 dark:border-green-400 py-3.5 active:opacity-75"
        onPress={() => router.push({ pathname: '/base-wifi', params: { id: base.hardwareId, ...(reachUrl ? { url: reachUrl } : {}) } })}
      >
        <Text className="text-base font-semibold text-green-700 dark:text-green-300">{t('nav.changeWifi')}</Text>
      </Pressable>
      <Text className="mt-2 ml-1 text-xs text-gray-500 dark:text-gray-400">{t('base.movedHint')}</Text>

      <CollectDetections base={base} onBaseChange={setBase} />

      {base.deviceId && base.apiKey ? (
        <>
          <Text className={heading}>{t('alerts.title')}</Text>
          <AlertsPause base={base} onBaseChange={setBase} />
        </>
      ) : null}

      <Text className={heading}>{t('base.onNetwork')}</Text>
      {publicPage ? (
        <Pressable accessibilityRole="link" className="ml-1 py-2 self-start" onPress={() => void Linking.openURL(publicPage)}>
          <Text className="text-sm font-semibold text-green-700 dark:text-green-300">{t('base.publicPage')}</Text>
        </Pressable>
      ) : null}
      {base.deviceId && base.apiKey ? (
        <ManageFromAnywhere apiKey={base.apiKey} />
      ) : (
        <Pressable accessibilityRole="link" className="ml-1 py-2 self-start" onPress={() => void Linking.openURL(MY_STATIONS_URL)}>
          <Text className="text-sm font-semibold text-green-700 dark:text-green-300">{t('base.manageOnNetwork')}</Text>
        </Pressable>
      )}

      <Pressable
        accessibilityRole="button"
        className="mt-8 items-center rounded-2xl bg-white dark:bg-gray-900 py-3.5 active:opacity-75"
        onPress={() =>
          Alert.alert(t('base.forgetTitle'), t('base.forgetBody'), [
            { text: t('common.cancel'), style: 'cancel' },
            { text: t('base.forget'), style: 'destructive', onPress: () => void removeBase(base.hardwareId).then(() => router.back()) },
          ])
        }
      >
        <Text className="text-sm font-semibold text-red-600 dark:text-red-300">{t('base.forgetButton')}</Text>
      </Pressable>
    </ScrollView>
  );
}
