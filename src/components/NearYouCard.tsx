import { View, Text, Pressable, Linking, ActivityIndicator } from 'react-native';
import { router } from 'expo-router';
import { useCellArrivals, useRegionDrift, useStationLocation } from '../hooks/useWildNetwork';
import { Ionicons } from '@expo/vector-icons';
import { WILDNETWORK_BASE, formatWeek, isSolidArrival, regionFor, type CellArrival } from '../lib/wildnetwork';
import { t } from '../i18n';
import { useLanguage } from '../stores/languageStore';

const RECENT_DAYS = 28;

function isRecent(week: string | null): boolean {
  if (!week) return false;
  return Date.now() - new Date(`${week}T00:00:00Z`).getTime() <= RECENT_DAYS * 24 * 60 * 60 * 1000;
}

function SpeciesLine({ name, sci, detail, heardHere }: { name: string; sci: string; detail: string; heardHere?: boolean }) {
  useLanguage();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${detail}${heardHere ? `, ${t('near.heardHere')}` : ''}`}
      className="flex-row items-center py-2 border-b border-gray-100 dark:border-gray-800 active:opacity-75"
      // An in-app page: the species is usually not one the station heard, and the browser may open a first-run screen.
      onPress={() => router.push({ pathname: '/wn-species/[name]', params: { name: sci } })}
    >
      <Text className="flex-1 text-sm font-medium text-gray-900 dark:text-gray-100">
        {name}
        {heardHere ? <Text className="text-xs font-normal text-green-700 dark:text-green-300">{'  '}{t('near.heardHere')}</Text> : null}
      </Text>
      <Text className="text-xs text-gray-500 dark:text-gray-400">{detail}</Text>
    </Pressable>
  );
}

/**
 * t('near.title'): seasonal arrivals and departures in the station's
 * 5-degree square and species moving within its continent.
 * `heardHere` holds scientific names this station has detected.
 */
export default function NearYouCard({ heardHere }: { heardHere: Set<string> }) {
  useLanguage();
  const loc = useStationLocation();
  const arrivals = useCellArrivals();
  const drift = useRegionDrift();

  if (!loc) {
    return (
      <View className="mt-3 rounded-2xl bg-white dark:bg-gray-900 p-4">
        <Text className="mb-1 text-base font-semibold text-gray-900 dark:text-gray-50">{t('near.title')}</Text>
        <Text className="mb-3 text-sm text-gray-400 dark:text-gray-500">
          {t('near.intro')}
        </Text>
        <Pressable
          className="items-center rounded-2xl border border-gray-200 dark:border-gray-700 py-3.5 active:opacity-75"
          onPress={() => router.push('/wildnetwork')}
        >
          <Text className="text-sm font-semibold text-gray-700 dark:text-gray-300">{t('near.setArea')}</Text>
        </Pressable>
      </View>
    );
  }

  const name = (a: { vernacularName: string | null; scientificName: string }) => a.vernacularName ?? a.scientificName;
  const rows = arrivals.data ?? [];
  const arrived = rows
    .filter((a) => isRecent(a.arrivalWeek) && !a.departureWeek && isSolidArrival(a))
    .sort((a, b) => (b.arrivalWeek ?? '').localeCompare(a.arrivalWeek ?? '') || b.detections - a.detections)
    .slice(0, 6);
  const leaving = rows
    .filter((a) => isRecent(a.departureWeek))
    .sort((a, b) => (b.departureWeek ?? '').localeCompare(a.departureWeek ?? '') || b.detections - a.detections)
    .slice(0, 4);
  const moving = (drift.data ?? []).slice(0, 3);
  const region = regionFor(loc.lat, loc.lon);

  const list = (title: string, items: CellArrival[], week: (a: CellArrival) => string | null) =>
    items.length > 0 ? (
      <View className="mb-3">
        <Text className="mb-1 ml-1 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">{title}</Text>
        {items.map((a) => (
          <SpeciesLine
            key={a.scientificName}
            name={name(a)}
            sci={a.scientificName}
            detail={t('near.weekOf', { week: formatWeek(week(a)) ?? '' })}
            heardHere={heardHere.has(a.scientificName)}
          />
        ))}
      </View>
    ) : null;

  return (
    <View className="mt-3 rounded-2xl bg-white dark:bg-gray-900 p-4">
      <Text className="mb-1 text-base font-semibold text-gray-900 dark:text-gray-50">{t('near.title')}</Text>
      <Text className="mb-3 text-sm text-gray-400 dark:text-gray-500">
        {t('near.across')}
      </Text>

      {arrivals.isLoading ? <ActivityIndicator className="my-3" /> : null}
      {arrivals.isError ? (
        <Text className="mb-3 text-sm text-gray-400">{t('wn.unreachable')}</Text>
      ) : null}
      {list(t('near.arrived'), arrived, (a) => a.arrivalWeek)}
      {list(t('near.leaving'), leaving, (a) => a.departureWeek)}
      {arrivals.isSuccess && (arrivals.data ?? []).length === 0 ? (
        // No seasonal data at all for this square: Wildlife Network has no stations here yet, not "no birds".
        <View className="mb-3">
          <Text className="text-sm text-gray-600 dark:text-gray-300">
            {t('near.noStations')}
          </Text>
          <Pressable className="mt-1" accessibilityRole="button" onPress={() => router.push('/onboarding')}>
            <Text className="text-sm font-semibold text-green-700 dark:text-green-300">{t('common.addDevice')}</Text>
          </Pressable>
        </View>
      ) : arrivals.isSuccess && arrived.length === 0 && leaving.length === 0 ? (
        <Text className="mb-3 text-sm text-gray-600 dark:text-gray-300">
          {t('near.nothing')}
        </Text>
      ) : null}

      {moving.length > 0 ? (
        <View className="mb-3">
          <Text className="mb-1 ml-1 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">{t('near.movingIn', { region: t(`region.${region}`) })}</Text>
          {moving.map((d) => (
            <SpeciesLine
              key={d.scientificName}
              name={name(d)}
              sci={d.scientificName}
              detail={`${Math.abs(d.driftDeg).toFixed(1)}° ${d.driftDeg < 0 ? t('near.south') : t('near.north')}`}
              heardHere={heardHere.has(d.scientificName)}
            />
          ))}
        </View>
      ) : null}

      <Pressable className="flex-row items-center gap-1.5 self-start" accessibilityRole="link" accessibilityLabel={t('near.openBrowser')} onPress={() => void Linking.openURL(WILDNETWORK_BASE)}>
        <Text className="text-sm font-semibold text-green-700 dark:text-green-300">{t('wn.openMap')}</Text>
        <Ionicons name="open-outline" size={14} color="#347F57" />
      </Pressable>
    </View>
  );
}
