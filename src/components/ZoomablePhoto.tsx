import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { remoteImage } from '../lib/remoteImage';
import { t } from '../i18n';

interface Props {
  /** The picture shown on the page. */
  uri: string;
  /** A larger version of it, when the source has one. */
  largeUri?: string;
  /** The (cropped) picture on the page; tapping it opens the whole photo. */
  children: ReactNode;
}

/** Opens the whole, uncropped photo full screen when tapped. A tap or the back button closes it. */
export default function ZoomablePhoto({ uri, largeUri, children }: Props) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [largeFailed, setLargeFailed] = useState(false);
  useEffect(() => setLargeFailed(false), [largeUri]);

  const close = () => setOpen(false);

  return (
    <>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={t('photo.open')}
        onPress={() => {
          setLoading(true);
          setOpen(true);
        }}
      >
        {children}
      </Pressable>
      <Modal visible={open} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('photo.close')}
          onPress={close}
          style={[styles.backdrop, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
        >
          {loading ? <ActivityIndicator size="large" color="#fff" style={StyleSheet.absoluteFill} /> : null}
          <Image
            source={remoteImage(largeUri && !largeFailed ? largeUri : uri)}
            onLoad={() => setLoading(false)}
            onError={() => {
              if (largeUri && !largeFailed) setLargeFailed(true);
              else setLoading(false);
            }}
            style={styles.photo}
            resizeMode="contain"
            accessibilityIgnoresInvertColors
          />
          <Ionicons name="close" size={28} color="#fff" style={[styles.close, { top: insets.top + 12 }]} />
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#000' },
  photo: { flex: 1, width: '100%' },
  close: { position: 'absolute', right: 16 },
});
