import { View, Text, Pressable } from 'react-native';
import { router } from 'expo-router';
import { ApiError } from '../lib/apiClient';
import { t } from '../i18n';
import { useLanguage } from '../stores/languageStore';

interface Props {
  error: Error | null;
  onRetry: () => void;
  /** Friendly noun for what failed, e.g. "sightings" or "stats" */
  subject?: string;
}

export default function ErrorState({ error, onRetry, subject = t('error.subject.data') }: Props) {
  useLanguage();
  const isAuth = error instanceof ApiError && error.isAuthError;

  if (isAuth) {
    return (
      <View className="flex-1 items-center justify-center bg-white gap-4 px-8">
        <Text className="text-4xl">🔑</Text>
        <Text className="text-center text-base font-semibold text-gray-800">
          {t('error.tokenExpired')}
        </Text>
        <Text className="text-center text-sm text-gray-500">
          {t('error.reconnectHint')}
        </Text>
        <Pressable
          className="mt-2 rounded-2xl bg-green-700 px-6 py-3 active:opacity-75"
          onPress={() => router.replace('/onboarding')}
        >
          <Text className="font-semibold text-white">{t('error.reconnect')}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View className="flex-1 items-center justify-center bg-white gap-4 px-6">
      <Text className="text-center text-base text-gray-600">
        {t('error.couldNotLoad', { subject })}
      </Text>
      <Pressable
        className="rounded-2xl bg-green-700 px-6 py-3 active:opacity-75"
        onPress={onRetry}
      >
        <Text className="font-semibold text-white">{t('error.retry')}</Text>
      </Pressable>
    </View>
  );
}
