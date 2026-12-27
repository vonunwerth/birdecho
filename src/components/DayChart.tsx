import { memo, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { clockIn } from '../lib/day';
import { heatStep, speciesByHour, type SpeciesHours } from '../lib/dayChart';
import { formatLocale, t } from '../i18n';
import { useLanguage } from '../stores/languageStore';
import type { Detection } from '../types/birdweather';

const FIRST_SPECIES = 10;
const HOURS = Array.from({ length: 24 }, (_, h) => h);

/** One green from light to dark; on the dark theme from dark to light, so more always stands out more. */
const HEAT = [
  { box: 'bg-green-100 dark:bg-green-700', text: 'text-gray-900 dark:text-white' },
  { box: 'bg-green-200 dark:bg-green-600', text: 'text-gray-900 dark:text-white' },
  { box: 'bg-green-300 dark:bg-green-500', text: 'text-gray-900 dark:text-white' },
  { box: 'bg-green-500 dark:bg-green-400', text: 'text-white dark:text-gray-950' },
  { box: 'bg-green-700 dark:bg-green-200', text: 'text-white dark:text-gray-950' },
];

function SpeciesHoursRow({ species, maxTotal, maxHour }: { species: SpeciesHours; maxTotal: number; maxHour: number }) {
  const heard = species.hours.flatMap((n, h) => (n ? [`${h}:00 ${n}`] : [])).join(', ');
  return (
    <View className="mt-3" accessible accessibilityLabel={`${species.name}, ${species.total}. ${heard}`}>
      <View className="flex-row items-center gap-2">
        <Text className="w-32 text-[13px] font-medium text-gray-900 dark:text-gray-50" numberOfLines={1}>
          {species.name}
        </Text>
        <View className="flex-1 flex-row items-center gap-1.5">
          <View style={{ flex: species.total }} className="h-2.5 rounded-r bg-green-500 dark:bg-green-400" />
          <Text className="text-xs font-semibold text-gray-700 dark:text-gray-200">
            {species.total.toLocaleString(formatLocale())}
          </Text>
          <View style={{ flex: maxTotal - species.total }} />
        </View>
      </View>
      <View className="mt-1 flex-row gap-px">
        {species.hours.map((n, h) => {
          const heat = n ? HEAT[heatStep(n, maxHour, HEAT.length)]! : null;
          return (
            <View
              key={h}
              className={`h-5 flex-1 items-center justify-center rounded-sm ${heat?.box ?? 'bg-gray-100 dark:bg-gray-800'}`}
            >
              {heat ? (
                <Text
                  allowFontScaling={false}
                  numberOfLines={1}
                  className={`font-semibold ${heat.text}`}
                  style={{ fontSize: n > 99 ? 6 : 9, lineHeight: 12 }}
                >
                  {n}
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

interface Props {
  /** All detections of the day. */
  records: Detection[];
  timezone?: string;
  /** Mark the current hour: only when the day is today. */
  isToday: boolean;
}

/** The day's species with their detections in total (bar) and per hour (heat strip), like BirdNET-Pi's daily chart. */
function DayChart({ records, timezone, isToday }: Props) {
  useLanguage();
  const [all, setAll] = useState(false);
  const { species, now } = useMemo(() => {
    const clock = clockIn(timezone);
    return { species: speciesByHour(records, clock), now: clock(new Date().toISOString())?.hour };
  }, [records, timezone]);
  if (!species.length) return null;
  const maxTotal = species[0]!.total;
  const maxHour = Math.max(...species.flatMap((s) => s.hours));

  return (
    <View className="mx-4 mt-3 rounded-2xl bg-white dark:bg-gray-900 p-4">
      <Text className="text-base font-semibold text-gray-900 dark:text-gray-50">{t('dayChart.title')}</Text>
      {(all ? species : species.slice(0, FIRST_SPECIES)).map((s) => (
        <SpeciesHoursRow key={s.key} species={s} maxTotal={maxTotal} maxHour={maxHour} />
      ))}
      <View className="mt-1.5 flex-row gap-px" accessible={false} importantForAccessibility="no-hide-descendants">
        {HOURS.map((h) => {
          const current = isToday && h === now;
          // Every third hour; the current one replaces a neighbour it would touch.
          const shown = current || (h % 3 === 0 && !(isToday && now !== undefined && Math.abs(h - now) === 1));
          return (
            <View key={h} className="h-4 flex-1 items-center overflow-visible">
              {shown ? (
                <Text
                  allowFontScaling={false}
                  numberOfLines={1}
                  className={current ? 'font-bold text-gray-900 dark:text-white' : 'text-gray-500 dark:text-gray-400'}
                  style={{ fontSize: 10, lineHeight: 14, width: 20, textAlign: 'center' }}
                >
                  {h}
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>
      <Text className="mt-0.5 text-center text-xs text-gray-500 dark:text-gray-400">{t('dayChart.hour')}</Text>
      {species.length > FIRST_SPECIES ? (
        <Pressable accessibilityRole="button" className="mt-2 items-center py-2 active:opacity-75" onPress={() => setAll(!all)}>
          <Text className="text-sm font-semibold text-green-700 dark:text-green-300">
            {all ? t('dayChart.less') : t('dayChart.all', { count: species.length })}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export default memo(DayChart);
