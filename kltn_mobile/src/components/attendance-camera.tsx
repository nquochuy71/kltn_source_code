import React, { useEffect, useRef, useState } from 'react';
import { Modal, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView } from 'expo-camera';
import { ProfileButton, ProfileFeedback } from './profile-ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function AttendanceCamera({ onClose, onCapture }: { onClose: () => void; onCapture: (dataUrl: string) => void }) {
  const theme = useTheme();
  const camera = useRef<CameraView>(null);
  const alive = useRef(true);
  const captureLock = useRef(false);
  const configuring = useRef(false);
  const [pictureSize, setPictureSize] = useState<string>();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const prepare = async () => {
    if (configuring.current) return;
    configuring.current = true;
    try {
      if (Platform.OS !== 'web' && camera.current) {
        const sizes = await camera.current.getAvailablePictureSizesAsync();
        const sorted = sizes.map(size => ({ size, pixels: size.split('x').map(Number).reduce((a, b) => a * b, 1) }))
          .filter(size => Number.isFinite(size.pixels) && size.pixels > 0).sort((a, b) => a.pixels - b.pixels);
        const selected = sorted.filter(size => size.pixels <= 1_300_000).pop() || sorted[0];
        if (alive.current && selected) setPictureSize(selected.size);
      }
    } catch {
      // Some cameras cannot enumerate sizes; capture still enforces the upload limit.
    } finally { if (alive.current) setReady(true); }
  };

  const capture = async () => {
    if (!ready || !camera.current || captureLock.current) return;
    captureLock.current = true;
    setBusy(true);
    setError('');
    try {
      const picture = await camera.current.takePictureAsync({ base64: true, quality: 0.45, imageType: 'jpg', exif: false });
      if (!alive.current) return;
      if (!picture?.base64) throw new Error('Không thể đọc ảnh. Vui lòng chụp lại.');
      const dataUrl = picture.base64.startsWith('data:') ? picture.base64 : `data:image/jpeg;base64,${picture.base64}`;
      if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl)) throw new Error('Không thể đọc ảnh JPEG. Vui lòng chụp lại.');
      if (dataUrl.length > 3_000_000) throw new Error('Ảnh quá lớn. Vui lòng chụp lại.');
      onCapture(dataUrl);
    } catch (cause) {
      if (alive.current) setError(cause instanceof Error ? cause.message : 'Không thể chụp ảnh.');
    } finally {
      captureLock.current = false;
      if (alive.current) setBusy(false);
    }
  };

  return <Modal visible animationType="slide" onRequestClose={onClose}>
    <SafeAreaView style={[styles.page, { backgroundColor: theme.background }]}>
      <View style={styles.content}>
        <CameraView ref={camera} style={styles.camera} facing="front" mode="picture" pictureSize={pictureSize}
          onCameraReady={() => { void prepare(); }}
          onMountError={() => { setReady(false); setError('Không mở được camera. Kiểm tra quyền camera rồi thử lại.'); }} />
        <ProfileFeedback message={error} error />
        <ProfileButton title="Chụp ảnh" onPress={() => { void capture(); }} busy={busy} disabled={!ready} />
        <ProfileButton title="Hủy" onPress={onClose} secondary disabled={busy} />
      </View>
    </SafeAreaView>
  </Modal>;
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: Spacing.four, alignItems: 'center' },
  content: { flex: 1, width: '100%', maxWidth: 480, gap: Spacing.three },
  camera: { flex: 1, borderRadius: Spacing.three, overflow: 'hidden' },
});
