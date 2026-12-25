import { View, Text, Pressable, Linking } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { fetchWikipediaUrl, nabuUrl } from '../lib/speciesLinks';
import { t } from '../i18n';
import { useLanguage } from '../stores/languageStore';

/** Links to read more about a species: its NABU bird portrait and Wikipedia article, each only when it exists. */
export default function SpeciesLinks({ scientificName }: { scientificName: string }) {
  const language = useLanguage();
  const { data: wikipedia } = useQuery({
    queryKey: ['wikipediaUrl', language, scientificName],
    queryFn: () => fetchWikipediaUrl(scientificName, language),
    enabled: !!scientificName,
    staleTime: 7 * 24 * 60 * 60 * 1000,
  });
  const nabu = nabuUrl(scientificName);
  if (!nabu && !wikipedia) return null;

  const link = (label: string, url: string) => (
    <Pressable accessibilityRole="link" className="flex-row items-center gap-1.5 self-start py-2" onPress={() => void Linking.openURL(url)}>
      <Text className="text-sm font-semibold text-green-700 dark:text-green-300">{label}</Text>
      <Ionicons name="open-outline" size={14} color="#347F57" />
    </Pressable>
  );
  return (
    <View className="mt-4 rounded-2xl bg-white dark:bg-gray-900 px-4 pt-3.5 pb-1.5">
      <Text className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">{t('speciesLinks.title')}</Text>
      {nabu ? link(t('speciesLinks.nabu'), nabu) : null}
      {wikipedia ? link(t('speciesLinks.wikipedia'), wikipedia) : null}
    </View>
  );
}
