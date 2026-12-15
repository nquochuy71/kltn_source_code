import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, type ScrollViewInstance } from 'react-native';
import { useFocusEffect } from 'expo-router';
import {
  ProfileButton as Button, ProfileFeedback as Feedback,
  ProfilePage as Page, ProfileSection as Section,
} from '@/components/profile-ui';
import { AttendanceMonthView } from '@/components/attendance-month-view';
import { BrandColors } from '@/constants/theme';
import { attendanceService } from '@/services/attendance.service';
import { attendanceData, attendanceError, shiftAttendanceMonth } from '@/utils/attendance';
import { getAuthSessionVersion } from '@/utils/token-storage';
import type { AttendanceHistory } from '@/utils/types';

export default function AttendanceHistoryScreen() {
  const [month, setMonth] = useState<string | undefined>();
  const [history, setHistory] = useState<AttendanceHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const request = useRef(0);
  const focused = useRef(false);
  const scrollRef = useRef<ScrollViewInstance>(null);

  const reload = useCallback(async () => {
    const id = ++request.current;
    const version = getAuthSessionVersion();
    setLoading(true); setError('');
    try {
      const data = attendanceData(await attendanceService.getHistory(month));
      if (focused.current && id === request.current && version === getAuthSessionVersion()) setHistory(data);
    } catch (cause) {
      if (focused.current && id === request.current && version === getAuthSessionVersion()) {
        setHistory(null);
        setError(attendanceError(cause, 'Không thể tải bảng công. Kiểm tra kết nối rồi thử lại.'));
      }
    } finally { if (focused.current && id === request.current) setLoading(false); }
  }, [month]);

  useFocusEffect(useCallback(() => {
    focused.current = true; void reload();
    return () => { focused.current = false; request.current++; };
  }, [reload]));

  const displayedMonth = history?.month || month;
  const changeMonth = (offset: number) => { if (displayedMonth && !loading) setMonth(shiftAttendanceMonth(displayedMonth, offset)); };

  return <Page title="Bảng công của tôi" back compactHeader edgeToEdge scrollRef={scrollRef} refreshing={loading && Boolean(history)} onRefresh={() => { void reload(); }}>
    {!history ? loading ? <ActivityIndicator accessibilityLabel="Đang tải bảng công" color={BrandColors.primary} /> : <Section>
      <Feedback message={error} error /><Button title="Thử lại" secondary onPress={() => { void reload(); }} />
    </Section> : <AttendanceMonthView key={history.month} history={history} loading={loading} scrollRef={scrollRef}
      onMonthChange={changeMonth} showCurrentMonth={Boolean(month)} onCurrentMonth={() => setMonth(undefined)} />}
  </Page>;
}
