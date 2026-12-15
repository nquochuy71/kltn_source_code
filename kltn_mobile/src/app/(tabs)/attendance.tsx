import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import {
  ProfileButton as Button, ProfileFeedback as Feedback,
  ProfilePage as Page, ProfileSection as Section,
} from '@/components/profile-ui';
import { AttendanceCamera } from '@/components/attendance-camera';
import { AttendanceNotice } from '@/components/attendance-notice';
import { BrandColors, ScreenLayout, Spacing, TextStyles } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { attendanceService } from '@/services/attendance.service';
import { attendanceData, attendanceDate, attendanceError, attendanceTime, attendanceTodayLabel, attendanceWarning, attendanceWfhLabel } from '@/utils/attendance';
import { getAuthSessionVersion } from '@/utils/token-storage';
import type { AttendanceToday } from '@/utils/types';

type GpsFix = { date: string; lat: number; lng: number; accuracy: number | null; timestamp: number };
type Selfie = { dataUrl: string; takenAt: number };
const EVIDENCE_MAX_AGE = 2 * 60 * 1000;

function hasFreshGps(fix: GpsFix | null, date: string): fix is GpsFix {
  return fix !== null && fix.date === date && Number.isFinite(fix.timestamp) &&
    Date.now() - fix.timestamp <= EVIDENCE_MAX_AGE && fix.timestamp <= Date.now() + 5000;
}

export default function AttendanceScreen() {
  const theme = useTheme();
  const [today, setToday] = useState<AttendanceToday | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [gps, setGps] = useState<GpsFix | null>(null);
  const [selfie, setSelfie] = useState<Selfie | null>(null);
  const [locating, setLocating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [openingCamera, setOpeningCamera] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [settingsNeeded, setSettingsNeeded] = useState(false);
  const [, requestCameraPermission, getCameraPermission] = useCameraPermissions();
  const focused = useRef(false);
  const generation = useRef(0);
  const loadId = useRef(0);
  const operation = useRef(false);
  const systemPrompt = useRef(false);
  const todayContext = useRef<Pick<AttendanceToday, 'date' | 'nextAction'> | null>(null);

  const clearSelfie = useCallback(() => { setSelfie(null); setCameraOpen(false); }, []);
  const clearEvidence = useCallback(() => { setGps(null); clearSelfie(); }, [clearSelfie]);
  const updateToday = useCallback((data: AttendanceToday | null) => {
    const previous = todayContext.current;
    if (previous?.date !== data?.date || previous?.nextAction !== data?.nextAction) {
      generation.current++;
      clearSelfie();
    }
    todayContext.current = data ? { date: data.date, nextAction: data.nextAction } : null;
    // Refreshing server data must not discard a usable GPS sample or renew its age.
    setGps(fix => data && hasFreshGps(fix, data.date) ? fix : null);
    setToday(data);
  }, [clearSelfie]);
  const reload = useCallback(async () => {
    const id = ++loadId.current;
    const version = getAuthSessionVersion();
    setLoading(true);
    setLoadError('');
    try {
      const data = attendanceData(await attendanceService.getToday());
      if (!focused.current || id !== loadId.current || version !== getAuthSessionVersion()) return null;
      updateToday(data);
      return data;
    } catch (cause) {
      if (focused.current && id === loadId.current && version === getAuthSessionVersion()) {
        updateToday(null);
        setLoadError(attendanceError(cause, 'Không thể tải chấm công. Kiểm tra kết nối rồi thử lại.'));
      }
      return null;
    } finally { if (focused.current && id === loadId.current) setLoading(false); }
  }, [updateToday]);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    clearEvidence();
    setError(''); setMessage('');
    void reload();
    return () => {
      focused.current = false;
      generation.current++;
      loadId.current++;
      clearEvidence();
      setError('');
    };
  }, [clearEvidence, reload]));

  useEffect(() => {
    let previous = AppState.currentState;
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background') {
        // A permission/settings activity is part of this attendance flow. Keep
        // GPS with its original timestamp so granting camera access cannot erase it.
        if (systemPrompt.current) clearSelfie();
        else { generation.current++; clearEvidence(); }
        setError('');
      }
      if (state === 'active' && previous !== 'active' && focused.current) void reload();
      previous = state;
    });
    return () => subscription.remove();
  }, [clearEvidence, clearSelfie, reload]);

  useEffect(() => {
    if (!gps) return;
    const timer = setTimeout(() => setGps(current => current === gps ? null : current),
      Math.max(0, gps.timestamp + EVIDENCE_MAX_AGE - Date.now()));
    return () => clearTimeout(timer);
  }, [gps]);

  const currentOperation = (id: number, version: number) => focused.current && AppState.currentState === 'active' &&
    generation.current === id && getAuthSessionVersion() === version;
  const busy = locating || submitting || openingCamera;

  const showSystemPrompt = async <T,>(request: () => Promise<T>): Promise<T> => {
    systemPrompt.current = true;
    try { return await request(); }
    finally {
      // Permission results can arrive before Android resumes our Activity.
      // Wait for that resume, rather than starting GPS/camera in the background.
      if (AppState.currentState !== 'active') {
        await new Promise<void>(resolve => {
          const finish = () => { clearTimeout(timer); subscription.remove(); resolve(); };
          const subscription = AppState.addEventListener('change', state => { if (state === 'active') finish(); });
          const timer = setTimeout(finish, 5000);
          if (AppState.currentState === 'active') finish();
        });
      }
      systemPrompt.current = false;
      if (AppState.currentState !== 'active') { generation.current++; clearEvidence(); }
    }
  };

  // Shared by the refresh icon and checkout. The caller
  // holds the operation lock so another tap cannot start a competing request.
  const acquireGps = async (date: string, id: number, version: number): Promise<GpsFix | null> => {
    setLocating(true); setGps(null); setError(''); setSettingsNeeded(false);
    try {
      let permission = await Location.getForegroundPermissionsAsync();
      if (!currentOperation(id, version)) return null;
      if (!permission.granted && permission.canAskAgain) {
        permission = await showSystemPrompt(() => Location.requestForegroundPermissionsAsync());
      }
      if (!currentOperation(id, version)) return null;
      if (!permission.granted) {
        setSettingsNeeded(!permission.canAskAgain);
        throw new Error('Cần cấp quyền vị trí để chấm công.');
      }
      if (!await Location.hasServicesEnabledAsync()) throw new Error('Vui lòng bật dịch vụ vị trí trên thiết bị.');
      if (!currentOperation(id, version)) return null;
      if (Platform.OS === 'android') {
        const providers = await Location.getProviderStatusAsync();
        if (!currentOperation(id, version)) return null;
        if (providers.networkAvailable === false) {
          try { await showSystemPrompt(() => Location.enableNetworkProviderAsync()); }
          catch { throw new Error('Vui lòng bật độ chính xác vị trí của Google để lấy GPS rồi thử lại.'); }
          if (!currentOperation(id, version)) return null;
        }
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const fix = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: false }),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Chưa lấy được GPS. Hãy ra nơi thoáng và thử lại.')), 20_000); }),
      ]).finally(() => { if (timer) clearTimeout(timer); });
      if (!currentOperation(id, version)) return null;
      if (fix.mocked) throw new Error('Vị trí giả lập không được dùng để chấm công.');
      const position: GpsFix = { date, lat: fix.coords.latitude, lng: fix.coords.longitude,
        accuracy: fix.coords.accuracy, timestamp: fix.timestamp };
      if (!hasFreshGps(position, date)) throw new Error('Vị trí đã cũ. Vui lòng lấy lại GPS.');
      setGps(position);
      return position;
    } catch (cause) {
      if (currentOperation(id, version)) setError(attendanceError(cause, 'Không thể lấy vị trí. Kiểm tra quyền GPS rồi thử lại.'));
      return null;
    } finally { setLocating(false); }
  };

  const locate = async () => {
    if (operation.current || loading || !today?.nextAction) return;
    operation.current = true;
    try { await acquireGps(today.date, generation.current, getAuthSessionVersion()); }
    finally { operation.current = false; }
  };

  const openCamera = async () => {
    if (operation.current || loading || !today?.nextAction) return;
    operation.current = true;
    const id = generation.current;
    const version = getAuthSessionVersion();
    setOpeningCamera(true); setError(''); setSettingsNeeded(false);
    try {
      let permission = await getCameraPermission();
      if (!currentOperation(id, version)) return;
      if (!permission.granted && permission.canAskAgain) {
        permission = await showSystemPrompt(requestCameraPermission);
      }
      if (!currentOperation(id, version)) return;
      if (!permission.granted) {
        setSettingsNeeded(!permission.canAskAgain);
        throw new Error('Cần cấp quyền camera để chụp selfie.');
      }
      setSelfie(null); setCameraOpen(true);
    } catch (cause) {
      if (currentOperation(id, version)) setError(attendanceError(cause, 'Không thể mở camera. Kiểm tra quyền camera rồi thử lại.'));
    } finally { operation.current = false; setOpeningCamera(false); }
  };

  const submit = async () => {
    if (operation.current || loading || !today?.nextAction || !today.attendanceEnabled) return;
    setError(''); setMessage('');
    if (today.nextAction === 'checkin' && !hasFreshGps(gps, today.date)) {
      setGps(null);
      setError('Chưa có vị trí GPS hiện tại. Vui lòng bấm nút làm mới vị trí trước khi check-in.');
      return;
    }
    if ((today.policy?.requiresSelfie && !selfie) || (selfie && Date.now() - selfie.takenAt > EVIDENCE_MAX_AGE)) {
      setSelfie(null); setError('Vui lòng chụp ảnh selfie mới trước khi chấm công.'); return;
    }
    operation.current = true;
    setSubmitting(true);
    const id = generation.current;
    const version = getAuthSessionVersion();
    const event = today.nextAction;
    const date = today.date;
    let stateReconciled = false;
    try {
      const position = hasFreshGps(gps, date) ? gps : await acquireGps(date, id, version);
      if (!position || !currentOperation(id, version)) return;
      if (selfie && Date.now() - selfie.takenAt > EVIDENCE_MAX_AGE) {
        setSelfie(null); setError('Ảnh selfie đã cũ. Vui lòng chụp lại trước khi chấm công.'); return;
      }
      const payload = { date, lat: position.lat, lng: position.lng, photoUrl: selfie?.dataUrl };
      const result = attendanceData(await (event === 'checkin' ? attendanceService.checkIn(payload) : attendanceService.checkOut(payload)));
      if (!currentOperation(id, version)) return;
      updateToday(result); clearSelfie();
      stateReconciled = true;
      setMessage(event === 'checkin' ? 'Đã check-in.' : 'Đã check-out.');
    } catch (cause) {
      if (!currentOperation(id, version)) return;
      // A timeout may happen after the server commits. Re-read before enabling another event.
      clearSelfie();
      const latest = await reload();
      stateReconciled = Boolean(latest);
      // reload may legitimately change the date/event and invalidate the old generation.
      if (!focused.current || getAuthSessionVersion() !== version) return;
      const accepted = Boolean(latest?.date === date && (event === 'checkin' ? latest.checkInTime : latest.checkOutTime));
      if (accepted) setMessage(event === 'checkin' ? 'Đã ghi nhận check-in trên máy chủ.' : 'Đã ghi nhận check-out trên máy chủ.');
      else setError(attendanceError(cause, 'Chưa xác nhận được kết quả chấm công. Vui lòng tải lại trạng thái.'));
    } finally {
      operation.current = false;
      setSubmitting(false);
      if (!stateReconciled && focused.current && generation.current !== id && getAuthSessionVersion() === version) void reload();
    }
  };

  const wfhLabel = today ? attendanceWfhLabel(today) : null;
  const warning = today ? attendanceWarning(today) : null;

  return <Page title="Chấm công" refreshing={loading && Boolean(today)} onRefresh={() => { if (!operation.current) void reload(); }}>
    {!today ? <Section>
      {loading ? <ActivityIndicator accessibilityLabel="Đang tải chấm công" color={BrandColors.primary} /> : <>
        <Feedback message={loadError} error /><Button title="Thử lại" secondary onPress={() => { void reload(); }} />
      </>}
    </Section> : <>
      <View style={[styles.card, { backgroundColor: theme.background, borderColor: theme.border }]}>
        <View style={[styles.cardHeader, { borderBottomColor: theme.border }]}>
          <View style={styles.labelRow}>
            <Ionicons name="finger-print-outline" size={18} color={BrandColors.primary} accessible={false} />
            <Text accessibilityRole="header" style={[styles.cardTitle, { color: theme.text }]}>Chấm công</Text>
          </View>
          {today.policy ? <Text style={[styles.shift, { color: theme.text }]}>
            {today.policy.standardCheckIn} – {today.policy.standardCheckOut}
          </Text> : null}
        </View>
        <View style={styles.gpsRow}>
          <View style={styles.gpsContent}>
            <View style={styles.labelRow}>
              <Ionicons name="location-outline" size={16} color={theme.textSecondary} accessible={false} />
              <Text style={[styles.label, { color: theme.textSecondary }]}>{today.nextAction ? 'Vị trí GPS' : 'Vị trí đã ghi nhận'}</Text>
            </View>
            <Text selectable style={[styles.value, { color: theme.text }]}>{locating ? 'Đang lấy vị trí…' : gps && gps.date === today.date ?
              `${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)}${gps.accuracy !== null ? ` · Sai số khoảng ${Math.round(gps.accuracy)} m` : ''}` :
              today.nextAction ? 'Chưa lấy vị trí hiện tại' : today.checkOutLocationName || today.checkInLocationName || 'Chưa có vị trí ghi nhận'}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={gps ? 'Lấy lại vị trí GPS' : 'Lấy vị trí GPS'}
            accessibilityState={{ disabled: busy || loading || !today.nextAction, busy: locating }}
            disabled={busy || loading || !today.nextAction} onPress={() => { void locate(); }}
            style={({ pressed }) => [styles.refreshButton, { opacity: busy || loading || !today.nextAction ? 0.5 : pressed ? 0.7 : 1 }]}>
            {locating ? <ActivityIndicator size="small" color={BrandColors.primary} /> :
              <Ionicons name="sync-outline" size={20} color={BrandColors.primary} />}
          </Pressable>
        </View>
        <View style={[styles.summary, { backgroundColor: theme.attendanceSurface }]}>
          {wfhLabel ? <Feedback message={wfhLabel} /> : null}
          <View style={styles.summaryHeader}>
            <Text style={[styles.dateStatus, { color: theme.textSecondary }]}>{attendanceDate(today.date)} · {attendanceTodayLabel(today)}</Text>
            {today.checkInTime ? <View style={[styles.recordedBadge, { backgroundColor: theme.brandSurface }]}>
              <View style={[styles.statusDot, { backgroundColor: theme.fileSpreadsheet }]} />
              <Text style={[styles.recordedLabel, { color: theme.fileSpreadsheet }]}>Đã ghi nhận</Text>
            </View> : null}
          </View>
          <View style={styles.times}>
            <View style={[styles.timeColumn, { backgroundColor: theme.background, borderColor: theme.attendanceBorder }]}>
              <Text style={[styles.timeLabel, { color: theme.textSecondary }]}>GIỜ VÀO</Text>
              <Text style={[styles.timeValue, { color: theme.text }]}>{attendanceTime(today.checkInTime)}</Text>
            </View>
            <View style={[styles.timeColumn, { backgroundColor: theme.background, borderColor: theme.attendanceBorder }]}>
              <Text style={[styles.timeLabel, { color: theme.textSecondary }]}>GIỜ RA</Text>
              <Text style={[styles.timeValue, { color: theme.text }]}>{attendanceTime(today.checkOutTime)}</Text>
            </View>
          </View>
        </View>
        {today.nextAction ? <View style={styles.selfieSection}>
          <View style={styles.labelRow}>
            <Ionicons name="camera-outline" size={16} color={theme.textSecondary} accessible={false} />
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              {today.policy?.requiresSelfie ? 'Ảnh selfie (bắt buộc)' : 'Ảnh selfie (không bắt buộc)'}
            </Text>
          </View>
          <Text style={[styles.value, { color: theme.text }]}>{selfie ? 'Đã chụp ảnh' : 'Chưa chụp ảnh'}</Text>
          {selfie ? <Image source={{ uri: selfie.dataUrl }} style={styles.selfie} accessibilityLabel="Ảnh selfie vừa chụp" /> : null}
          <Pressable accessibilityRole="button" accessibilityLabel={selfie ? 'Chụp lại ảnh' : 'Mở Camera'}
            accessibilityState={{ disabled: busy || loading, busy: openingCamera }} disabled={busy || loading}
            onPress={() => { void openCamera(); }} style={({ pressed }) => [styles.cameraButton, {
              borderColor: theme.border, backgroundColor: pressed ? theme.backgroundElement : theme.background,
              opacity: busy || loading ? 0.6 : 1,
            }]}>
            {openingCamera ? <ActivityIndicator size="small" color={BrandColors.primary} /> : <>
              <Ionicons name="camera-outline" size={20} color={BrandColors.primary} accessible={false} />
              <Text style={[styles.cameraLabel, { color: theme.text }]}>{selfie ? 'Chụp lại ảnh' : 'Mở Camera'}</Text>
            </>}
          </Pressable>
        </View> : null}
        <View style={[styles.cardFooter, {
          borderTopColor: today.nextAction ? theme.border : theme.attendanceBorder,
          backgroundColor: today.nextAction ? theme.backgroundElement : theme.background,
        }]}>
          {today.nextAction ? <Button title={today.nextAction === 'checkin' ? 'Check-in' : 'Check-out'} busy={submitting}
            disabled={busy || loading || Boolean(today.policy?.requiresSelfie && !selfie)} onPress={() => { void submit(); }} /> :
            today.checkOutTime ? <View style={styles.completionRow}>
              <View style={[styles.statusDot, { backgroundColor: theme.fileSpreadsheet }]} />
              <Text style={[styles.completionText, { color: theme.text }]}>{today.unavailableReason || 'Đã hoàn thành chấm công hôm nay.'}</Text>
            </View> : <Feedback message={today.unavailableReason || ''} />}
        </View>
      </View>
      {warning ? <Feedback message={warning} /> : null}
      <Feedback message={message} />
      {settingsNeeded ? <Button title="Mở cài đặt quyền" secondary onPress={() => { void Linking.openSettings().catch(() => setError('Vui lòng mở cài đặt thiết bị để cấp quyền.')); }} /> : null}
    </>}
    <Button title="Bảng công của tôi" secondary onPress={() => router.push('/attendance/history' as any)} />
    <Button title="Nghỉ phép / WFH" secondary onPress={() => router.push('/leave' as any)} />
    {cameraOpen ? <AttendanceCamera onClose={() => setCameraOpen(false)} onCapture={dataUrl => {
      setSelfie({ dataUrl, takenAt: Date.now() }); setCameraOpen(false);
    }} /> : null}
    {error ? <AttendanceNotice message={error} onClose={() => setError('')} /> : null}
  </Page>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: Spacing.three, overflow: 'hidden' },
  cardHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two,
    padding: ScreenLayout.cardPadding, borderBottomWidth: StyleSheet.hairlineWidth },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  cardTitle: TextStyles.sectionTitle,
  shift: TextStyles.body,
  gpsRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: ScreenLayout.cardPadding, paddingVertical: Spacing.two },
  gpsContent: { flex: 1, minWidth: 0, gap: Spacing.one },
  refreshButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  label: { flexShrink: 1, ...TextStyles.label },
  value: TextStyles.body,
  summary: { padding: ScreenLayout.cardPadding, gap: ScreenLayout.gap },
  summaryHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  dateStatus: { flexShrink: 1, fontSize: 11, lineHeight: 18, fontWeight: '600' },
  recordedBadge: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one,
    borderRadius: Spacing.three, paddingHorizontal: Spacing.two, paddingVertical: Spacing.half },
  recordedLabel: { fontSize: 10, lineHeight: 16, fontWeight: '600' },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  times: { flexDirection: 'row', gap: Spacing.two },
  timeColumn: { flex: 1, minWidth: 0, gap: Spacing.one, padding: Spacing.three, borderWidth: 1, borderRadius: 14 },
  timeLabel: { fontSize: 10, lineHeight: 16, fontWeight: '700', letterSpacing: 0.5 },
  timeValue: { fontSize: 24, lineHeight: 30, fontWeight: '700', fontVariant: ['tabular-nums'] },
  completionRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  completionText: { flex: 1, fontSize: 13, lineHeight: 20 },
  selfieSection: { padding: ScreenLayout.cardPadding, gap: Spacing.two },
  cameraButton: { minHeight: ScreenLayout.controlHeight, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.two,
    borderWidth: 1, borderRadius: Spacing.two, paddingHorizontal: ScreenLayout.padding, paddingVertical: Spacing.two },
  cameraLabel: TextStyles.button,
  cardFooter: { padding: ScreenLayout.cardPadding, borderTopWidth: StyleSheet.hairlineWidth },
  selfie: { width: '100%', aspectRatio: 1, maxHeight: 280, borderRadius: Spacing.two, resizeMode: 'contain' },
});
