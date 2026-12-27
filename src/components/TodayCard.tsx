import { Pressable, View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useApiAdapter } from '../hooks/useApiAdapter';
import { useStationStore } from '../stores/stationStore';
import { formatLocale, t } from '../i18n';
import { formatDay, formatTime } from '../lib/formatDate';
import type { DayTotals, Detection } from '../types/birdweather';
import { useLanguage } from '../stores/languageStore';

interface Props {
  latest?: Detection;
  timezone?: string;
  /** The past day being shown (YYYY-MM-DD); null for today. */
  day: string | null;
  /** The past day's totals, once known. */
  dayTotals?: DayTotals;
  onPrevious: () => void;
  onNext: () => void;
}

function DayButton({ label, icon, disabled, onPress }: {
  label: string;
  icon: 'chevron-back' | 'chevron-forward';
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      hitSlop={8}
      onPress={onPress}
      className={`h-9 w-9 items-center justify-center rounded-full bg-green-800 active:opacity-75 ${disabled ? 'opacity-30' : ''}`}
    >
      <Ionicons name={icon} size={20} color="#ffffff" />
    </Pressable>
  );
}

/** Feed header: totals and latest detection of today or of a past day, with arrows to change the day. */
export default function TodayCard({ latest, timezone, day, dayTotals, onPrevious, onNext }: Props) {
  useLanguage();
  const adapter = useApiAdapter();
  const isConnected = useStationStore((s) => s.isConnected);
  // Same key as the Stats tab, so the two share one request.
  const { data: stats } = useQuery({
    queryKey: ['stats', adapter?.cacheKey],
    queryFn: () => adapter!.fetchStats(),
    enabled: !!adapter && isConnected,
  });

  const detections = day ? dayTotals?.records : stats?.recordsToday;
  const species = day ? dayTotals?.species : stats?.uniqueSpecies;

  return (
    <View className="mx-4 mt-2 mb-3 rounded-3xl bg-green-900 px-5 py-5">
      <View className="flex-row items-center justify-between gap-2">
        <DayButton label={t('today.previousDay')} icon="chevron-back" onPress={onPrevious} />
        <Text
          className="flex-1 text-center text-[13px] font-bold uppercase tracking-widest text-gold-400"
          numberOfLines={1}
          accessibilityLiveRegion="polite"
        >
          {day ? formatDay(day) : t('common.today')}
        </Text>
        <DayButton label={t('today.nextDay')} icon="chevron-forward" disabled={!day} onPress={onNext} />
      </View>
      <View className="mt-2 flex-row items-end gap-6">
        <View>
          <Text className="text-4xl font-bold text-white">
            {detections?.toLocaleString(formatLocale()) ?? '–'}
          </Text>
          <Text className="text-xs text-green-200">{t('today.detections')}</Text>
        </View>
        <View>
          <Text className="text-4xl font-bold text-white">
            {species?.toLocaleString(formatLocale()) ?? '–'}
          </Text>
          <Text className="text-xs text-green-200">
            {day
              ? t('today.speciesDay')
              : stats?.fromNetworkDays
                ? t('today.speciesDays', { days: stats.fromNetworkDays })
                : t('today.speciesAll')}
          </Text>
        </View>
      </View>
      {latest ? (
        <View className="mt-4 flex-row items-center gap-2 rounded-2xl bg-green-800 px-3 py-2">
          <View className="h-2 w-2 rounded-full bg-gold-400" />
          <Text className="flex-1 text-sm text-green-50" numberOfLines={1}>
            {t('today.latest')} <Text className="font-semibold text-white">{latest.commonName}</Text>
          </Text>
          <Text className="text-xs text-green-200">{formatTime(latest.timestamp, timezone)}</Text>
        </View>
      ) : null}
    </View>
  );
}
