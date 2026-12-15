import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ProfileButton, ProfileFeedback, ProfilePage } from '@/components/profile-ui';
import { BrandColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { employeeService } from '@/services/employee.service';
import { profileErrorMessage } from '@/utils/profile';
import type { EmployeeDirectoryItem } from '@/utils/types';

export default function EmployeeDirectoryScreen() {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<EmployeeDirectoryItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(async (nextPage = 1) => {
    const id = ++requestId.current;
    if (nextPage === 1) { setLoading(true); setItems([]); setPage(1); setTotalPages(1); }
    else setMoreLoading(true);
    try {
      const data = await employeeService.getDirectory(search, nextPage);
      if (id !== requestId.current) return;
      setItems(current => nextPage === 1 ? data.items : [...current, ...data.items]);
      setPage(nextPage);
      setTotalPages(data.pagination.totalPages);
      setError('');
    } catch (cause) {
      if (id === requestId.current) setError(profileErrorMessage(cause, 'Không thể tải danh bạ nhân viên.'));
    } finally {
      if (id === requestId.current) { setLoading(false); setMoreLoading(false); }
    }
  }, [search]);

  useEffect(() => {
    const request = requestId;
    void Promise.resolve().then(() => load());
    return () => { request.current++; };
  }, [load]);

  return <ProfilePage title="Danh bạ nhân viên" back compactHeader refreshing={loading && items.length > 0} onRefresh={() => { void load(); }}>
    <View style={[styles.search, { borderColor: theme.border, backgroundColor: theme.background }]}>
      <Ionicons name="search-outline" size={20} color={theme.textSecondary} accessible={false} />
      <TextInput value={query} onChangeText={setQuery} maxLength={100} accessibilityLabel="Tìm nhân viên"
        placeholder="Tìm tên, email hoặc mã nhân viên" placeholderTextColor={theme.textSecondary}
        style={[styles.input, { color: theme.text }]} />
      {query ? <Pressable accessibilityRole="button" accessibilityLabel="Xóa tìm kiếm" onPress={() => setQuery('')}>
        <Ionicons name="close-outline" size={21} color={theme.textSecondary} />
      </Pressable> : null}
    </View>
    <ProfileFeedback message={error} error />
    {loading && !items.length ? <ActivityIndicator color={BrandColors.primary} style={styles.loading} /> : null}
    {!loading && !items.length && !error ? <Text style={[styles.empty, { color: theme.textSecondary }]}>Không tìm thấy nhân viên.</Text> : null}
    <View style={styles.list}>{items.map(item => <Pressable key={item.id} accessibilityRole="button"
      accessibilityLabel={`Xem hồ sơ ${item.name}`}
      onPress={() => router.push({ pathname: '/employees/[id]', params: { id: item.id } })}
      style={({ pressed }) => [styles.row, { borderColor: theme.border, backgroundColor: pressed ? theme.backgroundElement : theme.background }]}>
      <View style={[styles.avatar, { backgroundColor: theme.brandSurface }]}>
        <Text style={styles.initial}>{item.name.trim().slice(0, 1).toUpperCase()}</Text>
      </View>
      <View style={styles.details}>
        <Text numberOfLines={1} style={[styles.name, { color: theme.text }]}>{item.name}</Text>
        <Text numberOfLines={1} style={[styles.meta, { color: theme.textSecondary }]}>{item.code} · {item.positionName}</Text>
        <Text numberOfLines={1} style={[styles.meta, { color: theme.textSecondary }]}>{item.departmentName}</Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={theme.textSecondary} accessible={false} />
    </Pressable>)}</View>
    {moreLoading ? <ActivityIndicator color={BrandColors.primary} style={styles.loading} /> : null}
    {!loading && page < totalPages ? <ProfileButton title="Xem thêm" secondary disabled={moreLoading} onPress={() => { void load(page + 1); }} /> : null}
    {error && !items.length ? <ProfileButton title="Thử lại" secondary onPress={() => { void load(); }} /> : null}
  </ProfilePage>;
}

const styles = StyleSheet.create({
  search: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: Spacing.two,
    borderWidth: 1, borderRadius: 12, paddingHorizontal: Spacing.three },
  input: { flex: 1, minWidth: 0, minHeight: 46, fontSize: 14 },
  list: { gap: Spacing.two },
  row: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: Spacing.three,
    borderWidth: 1, borderRadius: 14, padding: Spacing.three },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  initial: { fontSize: 18, fontWeight: '700', color: BrandColors.primary },
  details: { flex: 1, minWidth: 0, gap: Spacing.one },
  name: { fontSize: 15, fontWeight: '700' },
  meta: { fontSize: 12 },
  empty: { textAlign: 'center', paddingVertical: Spacing.five },
  loading: { marginVertical: Spacing.four },
});
