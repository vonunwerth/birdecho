import { View, Text } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { fetchLastReport } from '../lib/wildnetwork';
import { t } from '../i18n';
import { useLanguage } from '../stores/languageStore';

function ago(date: Date): string {
  const m = Math.max(0, Math.round((Date.now() - date.getTime()) / 60_000));
  if (m < 2) return t('time.justNow');
  if (m < 90) return t('time.minutesAgo', { count: m });
  const h = Math.round(m / 60);
  return h < 48 ? t('time.hoursAgo', { count: h }) : t('time.daysAgo', { count: Math.round(h / 24) });
}

/** "Is my Pi sending?": when the station's agent last reported to Wildlife Network, checked every minute. */
export default function StationStatus({ deviceId }: { deviceId: string }) {
  useLanguage();
  const { data, isError, isLoading } = useQuery({
    queryKey: ['wildnetwork', 'device', deviceId],
    queryFn: () => fetchLastReport(deviceId),
    refetchInterval: 60_000,
  });
  // The agent reports every 15 minutes; an hour without a report means it has stopped.
  const fresh = data ? Date.now() - data.getTime() < 60 * 60_000 : false;
  const [dot, text] = isLoading ? ['bg-gray-300', t('status.checking')]
    : isError ? ['bg-gray-300', t('wn.unreachable')]
    : !data ? ['bg-amber-500', t('status.never')]
    : fresh ? ['bg-green-600', t('status.sending', { ago: ago(data) })]
    : ['bg-red-500', t('status.silent', { ago: ago(data) })];
  return (
    <View className="mb-6 flex-row items-start gap-2.5 rounded-2xl bg-white dark:bg-gray-900 p-4">
      <View className={`mt-1 h-2.5 w-2.5 rounded-full ${dot}`} />
      <Text className="flex-1 text-sm text-gray-700 dark:text-gray-200">{text}</Text>
    </View>
  );
}
