import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, ActivityIndicator, TextInput, Platform, AppState } from 'react-native';
import {
  BASE_HOTSPOT_URL,
  canJoinHotspot,
  getBaseInfo,
  hotspotPassword,
  joinHotspot,
  leaveHotspot,
  normalizeSetupCode,
  routeToBase,
} from '../lib/base';
import { saveBase, type ManagedBase } from '../lib/secureStorage';
import { HOTSPOT_POLL, isBaseInfo, pollUntil } from '../lib/baseFind';
import { SetupCodeError, StoreError, runPickup, type PickupProgress } from '../lib/pickup';
import { fileOutbox, flushOutbox, getLastPickup, setLastPickup, waitingCounts, type LastPickup } from '../lib/outbox';
import { ago } from '../lib/baseHealth';
import { bluetoothTransport, wifiTransport, type BaseTransport } from '../lib/baseTransport';
import { connectBase, findBase, prepareBluetooth } from '../lib/baseBle';
import { BleBusyError } from '../lib/bleClient';
import { t } from '../i18n';
import { useLanguage } from '../stores/languageStore';

type Phase = 'idle' | 'joining' | 'manual-join' | 'bluetooth' | 'collecting' | 'uploading';

const heading = 'mt-6 mb-2 ml-1 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400';

/**
 * t('collect.title') for a Base with no 4G or Wi-Fi: join its hotspot (or connect by Bluetooth), store each
 * batch on the phone, then acknowledge it. The outbox goes to Wildlife Network with the Base's own key whenever
 * the phone is online. Both ways use the same pickup (runPickup) and outbox; see baseTransport.ts.
 */
export default function CollectDetections({ base, onBaseChange }: { base: ManagedBase; onBaseChange: (b: ManagedBase) => void }) {
  useLanguage();
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState<PickupProgress>({ batches: 0, collected: 0 });
  const [waiting, setWaiting] = useState<number | null>(null);
  const [last, setLast] = useState<LastPickup | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typedCode, setTypedCode] = useState('');
  const [askCode, setAskCode] = useState(!base.setupCode);
  const [bleStep, setBleStep] = useState('');
  const cancelled = useRef(false);
  const hasKey = !!base.apiKey;

  const refresh = useCallback(async () => {
    const [counts, lp] = await Promise.all([waitingCounts().catch(() => ({}) as Record<string, number>), getLastPickup(base.hardwareId)]);
    setWaiting(counts[base.hardwareId] ?? 0);
    setLast(lp);
  }, [base.hardwareId]);

  useEffect(() => {
    void refresh();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void refresh();
    });
    return () => {
      cancelled.current = true;
      sub.remove();
    };
  }, [refresh]);

  const upload = useCallback(async () => {
    setPhase('uploading');
    const r = (await flushOutbox())[base.hardwareId];
    await refresh();
    setPhase('idle');
    if (r?.outcome === 'key') setError(t('collect.badKey'));
    else if (r?.outcome === 'rejected') setError(t('collect.refused'));
    else if (r && r.sent > 0) setMessage(t('collect.uploaded', { count: r.sent }));
    return r;
  }, [base.hardwareId, refresh]);

  /** Collect over a transport that is ready: the Base's Wi-Fi (the phone is on it) or a signed-in Bluetooth session. */
  const collect = useCallback(
    async (code: string, transport: BaseTransport = wifiTransport(BASE_HOTSPOT_URL, code)) => {
      setPhase('collecting');
      setProgress({ batches: 0, collected: 0 });
      const wifi = transport.kind === 'wifi';
      try {
        const info = await transport.info();
        if (info.hardwareId !== base.hardwareId) {
          throw new Error(
            wifi
              ? t('collect.wrongWifi', { name: info.name ?? info.hostname, ssid: base.ssid || t('collect.thisBaseWifi') })
              : t('collect.otherBase', { name: info.name ?? info.hostname }),
          );
        }
        const r = await runPickup({
          fetchBatch: () => transport.fetchBatch(),
          store: (events) => fileOutbox.add(base.hardwareId, events),
          ack: (cursor) => transport.ack(cursor),
          onProgress: setProgress,
          cancelled: () => cancelled.current,
        });
        if (r.error instanceof SetupCodeError) {
          setAskCode(true);
          throw new Error(`${r.error.message} ${t('collect.typeCodeBelow')}`);
        }
        if (r.error instanceof StoreError) throw new Error(t('collect.storeFailed', { error: r.error.message }));
        if (code !== base.setupCode && r.batches > 0) {
          const next = { ...base, setupCode: code };
          await saveBase(next);
          onBaseChange(next);
          setAskCode(false);
        }
        if (r.batches > 0 || r.done) {
          const lp = { at: new Date().toISOString(), collected: r.collected, batches: r.batches };
          await setLastPickup(base.hardwareId, lp);
        }
        if (r.error) {
          throw new Error(t('collect.stopped', { count: r.collected, error: r.error.message }));
        }
        setMessage(
          r.collected
            ? `${t('collect.collected', { count: r.collected, batches: r.batches })} ${wifi && Platform.OS === 'ios' ? t('collect.uploadLaterIos') : t('collect.uploadLater')}`
            : t('collect.nothing'),
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : t('collect.failed'));
      } finally {
        await transport.close();
        if (wifi) leaveHotspot();
        await refresh();
        setPhase('idle');
      }
      // Online again (Android leaves the hotspot at once): try the upload straight away.
      void upload();
    },
    [base, onBaseChange, refresh, upload],
  );

  const code = normalizeSetupCode(askCode ? typedCode : base.setupCode);

  async function start() {
    setError(null);
    setMessage(null);
    if (!code) return setError(t('collect.typeCode'));
    cancelled.current = false;
    if (canJoinHotspot() && base.ssid) {
      setPhase('joining');
      const r = await joinHotspot(base.ssid, code);
      if (r === 'connected') {
        routeToBase(true);
        return collect(code);
      }
      if (r !== 'unsupported') {
        setPhase('idle');
        return setError(t('collect.joinFailed'));
      }
    }
    setPhase('manual-join');
  }

  /** Collect over Bluetooth: no change of Wi-Fi. Permission is asked here, when the user chose it, not before. */
  async function startBluetooth() {
    setError(null);
    setMessage(null);
    if (!code) return setError(t('collect.typeCode'));
    cancelled.current = false;
    setPhase('bluetooth');
    setBleStep(t('collect.checkingBle'));
    try {
      const ready = await prepareBluetooth();
      if (ready === 'denied') {
        throw new Error(t('collect.bleDenied'));
      }
      if (ready === 'off') throw new Error(t('collect.bleOff'));
      if (ready === 'unsupported') throw new Error(t('collect.bleUnsupported'));
      setBleStep(t('wifi.looking'));
      const device = await findBase(base.hardwareId);
      if (!device) {
        throw new Error(t('collect.bleNotFound'));
      }
      setBleStep(t('collect.connecting'));
      const session = await connectBase(device, code);
      await collect(code, bluetoothTransport(session));
    } catch (e) {
      if (e instanceof SetupCodeError) setAskCode(true);
      setError(
        e instanceof BleBusyError || e instanceof SetupCodeError || e instanceof Error
          ? e.message
          : t('collect.bleFailed'),
      );
      setPhase('idle');
    }
  }

  // Joining by hand: wait until this Base answers on its hotspot, then collect.
  const [waitRun, setWaitRun] = useState(0);
  const [waitTimedOut, setWaitTimedOut] = useState(false);
  useEffect(() => {
    if (phase !== 'manual-join' || !code) return;
    let stop = false;
    setWaitTimedOut(false);
    void pollUntil(
      async () => {
        const i = await getBaseInfo(BASE_HOTSPOT_URL, HOTSPOT_POLL.requestMs);
        return isBaseInfo(i) ? i : null;
      },
      { intervalMs: HOTSPOT_POLL.intervalMs, timeoutMs: HOTSPOT_POLL.timeoutMs, cancelled: () => stop },
    ).then((i) => {
      if (stop) return;
      if (i) void collect(code);
      else setWaitTimedOut(true);
    });
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') setWaitRun((n) => n + 1);
    });
    return () => {
      stop = true;
      sub.remove();
    };
  }, [phase, waitRun, code, collect]);

  const busy = phase !== 'idle' && phase !== 'manual-join';

  return (
    <View>
      <Text className={heading}>{t('collect.title')}</Text>
      <View className="rounded-2xl bg-white dark:bg-gray-900 px-4 py-3">
        <Text className="text-sm text-gray-700 dark:text-gray-200">
          {waiting == null ? t('collect.checking') : waiting === 0 ? t('collect.noneWaiting') : t('collect.waiting', { count: waiting })}
        </Text>
        <Text className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          {last ? t('collect.lastPickup', { ago: ago(last.at), count: last.collected }) : t('collect.noPickup')}
        </Text>
      </View>

      {!hasKey ? (
        <Text className="mt-2 ml-1 text-sm text-gray-600 dark:text-gray-300">
          {t('collect.noKey')}
        </Text>
      ) : (
        <>
          <Text className="mt-2 ml-1 text-xs text-gray-500 dark:text-gray-400">
            {t('collect.intro')}
          </Text>
          {askCode ? (
            <TextInput
              className="mt-3 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-4 py-3.5 text-gray-900 dark:text-gray-50"
              value={typedCode}
              onChangeText={setTypedCode}
              placeholder={t('collect.codePlaceholder')}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={11}
              accessibilityLabel={t('collect.codeLabel')}
            />
          ) : null}

          {phase === 'manual-join' && code ? (
            <View className="mt-3 rounded-2xl bg-white dark:bg-gray-900 p-4">
              <Text className="text-sm text-gray-800 dark:text-gray-100">
                {t('join.step1', { path: Platform.OS === 'ios' ? t('join.pathIos') : t('join.pathAndroid') })}
              </Text>
              <Text className="mt-2 text-sm text-gray-800 dark:text-gray-100">{t('join.step2')}</Text>
              <Text selectable className="mt-1 ml-4 text-[15px] font-semibold text-gray-900 dark:text-gray-50">{base.ssid || t('collect.ssidOnLabel')}</Text>
              <Text className="mt-2 text-sm text-gray-800 dark:text-gray-100">{t('join.step3')}</Text>
              <Text selectable className="mt-1 ml-4 font-mono text-[15px] text-gray-900 dark:text-gray-50">{hotspotPassword(code)}</Text>
              <Text className="mt-2 text-sm text-gray-800 dark:text-gray-100">{t('join.step4Collect')}</Text>
              {waitTimedOut ? (
                <Text className="mt-3 text-sm text-amber-700 dark:text-amber-300">{t('collect.noAnswer')}</Text>
              ) : (
                <View className="mt-3 flex-row items-center">
                  <ActivityIndicator color="#347F57" />
                  <Text className="ml-3 text-sm text-gray-600 dark:text-gray-300">{t('collect.waitingBase')}</Text>
                </View>
              )}
              <View className="mt-3 flex-row gap-4">
                <Pressable accessibilityRole="button" onPress={() => setWaitRun((n) => n + 1)}>
                  <Text className="text-sm font-semibold text-green-700 dark:text-green-300">{t('collect.tryAgain')}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={() => setPhase('idle')}>
                  <Text className="text-sm font-semibold text-gray-600 dark:text-gray-300">{t('common.cancel')}</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {busy ? (
            <View className="mt-3 flex-row items-center rounded-2xl bg-white dark:bg-gray-900 px-4 py-3.5">
              <ActivityIndicator color="#347F57" />
              <Text className="ml-3 flex-1 text-sm text-gray-700 dark:text-gray-200">
                {phase === 'joining'
                  ? t('collect.joining')
                  : phase === 'bluetooth'
                    ? `Bluetooth: ${bleStep}`
                  : phase === 'uploading'
                    ? t('collect.uploading')
                    : t('collect.progress', { batches: progress.batches, count: progress.collected })}
              </Text>
            </View>
          ) : null}

          {error ? <Text className="mt-3 text-sm text-red-600">{error}</Text> : null}
          {message ? <Text className="mt-3 text-sm text-green-800 dark:text-green-300">{message}</Text> : null}

          {phase === 'idle' ? (
            <Pressable accessibilityRole="button" className="mt-3 items-center rounded-2xl bg-green-700 py-3.5 active:opacity-75" onPress={() => void start()}>
              <Text className="text-base font-semibold text-white">{t('collect.title')}</Text>
            </Pressable>
          ) : null}
          {phase === 'idle' ? (
            <>
              <Pressable
                accessibilityRole="button"
                className="mt-2 items-center rounded-2xl border border-green-700 py-3 active:opacity-75"
                onPress={() => void startBluetooth()}
              >
                <Text className="text-base font-semibold text-green-700 dark:text-green-300">{t('collect.overBluetooth')}</Text>
              </Pressable>
              <Text className="mt-1 ml-1 text-xs text-gray-500 dark:text-gray-400">
                {t('collect.bleHint')}
              </Text>
            </>
          ) : null}
          {phase === 'idle' && (waiting ?? 0) > 0 ? (
            <Pressable accessibilityRole="button" className="mt-2 items-center py-2 active:opacity-75" onPress={() => void upload()}>
              <Text className="text-sm font-semibold text-green-700 dark:text-green-300">{t('collect.uploadNow')}</Text>
            </Pressable>
          ) : null}
        </>
      )}
    </View>
  );
}
