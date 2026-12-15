import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors, DangerColors, ScreenLayout, Spacing, TextStyles } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export function ProfileSummarySkeleton() {
  const theme = useTheme();
  const block = (style: StyleProp<ViewStyle>) => <View style={[styles.skeletonBlock, { backgroundColor: theme.backgroundSelected }, style]} />;

  return <View accessible accessibilityLabel="Đang tải hồ sơ cá nhân" accessibilityState={{ busy: true }}
    style={[styles.summaryCard, { backgroundColor: theme.background, borderColor: theme.border }]}>
    {block({ height: 7, borderRadius: 0 })}
    <View style={styles.summaryBody}>
      <View style={styles.summaryIdentity}>
        {block(styles.skeletonAvatar)}
        <View style={[styles.summaryIdentityText, styles.skeletonIdentityText]}>
          {block({ height: 24, width: '75%' })}
          {block({ height: 16, width: '90%' })}
          {block({ height: 14, width: '80%' })}
        </View>
      </View>
      <View style={[styles.summaryDivider, { backgroundColor: theme.backgroundElement }]} />
      <View style={styles.summaryStats}>
        {[0, 1].map(index => <View key={index} style={[styles.summaryStat, styles.skeletonStat, { backgroundColor: theme.attendanceSurface }]}>
          {block({ height: 12, width: '70%' })}
          {block({ height: 20, width: '80%' })}
        </View>)}
      </View>
      <View style={[styles.skeletonTabs, { borderBottomColor: theme.border }]}>
        {[0, 1].map(index => <View key={index} style={styles.skeletonTab}>{block({ height: 16, width: '80%' })}</View>)}
      </View>
      <View>
        <View style={styles.skeletonEdit}>{block({ height: 16, width: 76 })}</View>
        {[0, 1, 2, 3].map(index => <View key={index} style={styles.skeletonRow}>
          {block({ height: 16, width: '32%' })}
          {block({ height: 16, width: index === 3 ? '48%' : '40%' })}
        </View>)}
      </View>
      <View style={[styles.skeletonActions, { borderTopColor: theme.backgroundElement }]}>
        {block(styles.skeletonAction)}
        {block(styles.skeletonAction)}
      </View>
    </View>
  </View>;
}

export function ProfileOverviewCard({ title, icon, onEdit, children }: {
  title?: string; icon?: IconName; onEdit?: () => void; children: React.ReactNode;
}) {
  const theme = useTheme();
  return <View style={[styles.card, { backgroundColor: theme.background, borderColor: theme.border }]}>
    {title ? <View style={[styles.heading, { borderBottomColor: theme.backgroundElement }]}>
      {icon ? <View style={[styles.headingIcon, { backgroundColor: theme.brandSurface }]}>
        <Ionicons name={icon} size={20} color={BrandColors.primary} accessible={false} />
      </View> : null}
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{title}</Text>
      {onEdit ? <Pressable accessibilityRole="button" accessibilityLabel="Chỉnh sửa thông tin cá nhân"
        onPress={onEdit} style={({ pressed }) => [styles.editButton, { opacity: pressed ? 0.65 : 1 }]}>
        <Text style={[styles.editLabel, { color: BrandColors.primary }]}>Chỉnh sửa</Text>
        <Ionicons name="create-outline" size={17} color={BrandColors.primary} accessible={false} />
      </Pressable> : null}
    </View> : null}
    {children}
  </View>;
}

export function ProfileSummaryCard({ name, position, department, contract, code, hireDate, avatar, children }: {
  name: string; position?: string; department?: string; contract?: string; code: string; hireDate?: string;
  avatar: React.ReactNode; children?: React.ReactNode;
}) {
  const theme = useTheme();
  return <View style={[styles.summaryCard, { backgroundColor: theme.background, borderColor: theme.border }]}>
    <View style={styles.summaryAccent} />
    <View style={styles.summaryBody}>
      <View style={styles.summaryIdentity}>
        {avatar}
        <View style={styles.summaryIdentityText}>
          <View style={styles.summaryNameRow}>
            <Text selectable style={[styles.summaryName, { color: theme.text }]}>{name}</Text>
            {contract ? <View style={[styles.summaryContract, { backgroundColor: theme.brandSurface }]}>
              <View style={styles.summaryContractDot} />
              <Text style={styles.summaryContractLabel}>{contract}</Text>
            </View> : null}
          </View>
          <Text style={[styles.summaryPosition, { color: BrandColors.primary }]}>{position || 'Chưa cập nhật vị trí'}</Text>
          <Text style={[styles.summaryDepartment, { color: theme.textSecondary }]}>{department || 'Chưa cập nhật phòng ban'}</Text>
        </View>
      </View>
      <View style={[styles.summaryDivider, { backgroundColor: theme.backgroundElement }]} />
      <View style={styles.summaryStats}>
        <View style={[styles.summaryStat, { backgroundColor: theme.attendanceSurface }]}>
          <Text style={[styles.summaryStatLabel, { color: theme.textSecondary }]}>Mã nhân viên</Text>
          <Text selectable style={[styles.summaryStatValue, { color: theme.text }]}>{code || 'Chưa cập nhật'}</Text>
        </View>
        <View style={[styles.summaryStat, { backgroundColor: theme.attendanceSurface }]}>
          <Text style={[styles.summaryStatLabel, { color: theme.textSecondary }]}>Ngày gia nhập</Text>
          <Text selectable style={[styles.summaryStatValue, { color: theme.text }]}>{hireDate || 'Chưa cập nhật'}</Text>
        </View>
      </View>
      {children}
    </View>
  </View>;
}

export function ProfileOverviewRow({ label, value, icon, placeholder = 'Chưa cập nhật', badge, accent = false }: {
  label: string; value?: string; icon?: IconName; placeholder?: string; badge?: 'code' | 'contract'; accent?: boolean;
}) {
  const theme = useTheme();
  return <View style={styles.row}>
    <View style={styles.labelGroup}>
      {icon ? <Ionicons name={icon} size={18} color={theme.textSecondary} accessible={false} /> : null}
      <Text style={[styles.label, { color: theme.textSecondary }]}>{label}</Text>
    </View>
    <View style={styles.valueColumn}>
      <Text selectable style={[
        styles.value, { color: value ? (accent || badge ? BrandColors.primary : theme.text) : theme.textSecondary },
        !value && styles.placeholder,
        value && badge ? [styles.badge, { backgroundColor: theme.brandSurface }, badge === 'contract' && styles.contractBadge] : null,
      ]}>{value || placeholder}</Text>
    </View>
  </View>;
}

export function ProfileOverviewAction({ title, icon, danger = false, compact = false, onPress }: {
  title: string; icon: IconName; danger?: boolean; compact?: boolean; onPress: () => void;
}) {
  const theme = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress}
    style={({ pressed }) => [styles.action, compact && styles.compactAction, {
      borderColor: danger ? DangerColors.background : theme.border,
      backgroundColor: danger ? DangerColors.background : pressed ? theme.backgroundElement : theme.background,
      opacity: pressed ? 0.85 : 1,
    }]}>
    <Ionicons name={icon} size={compact ? 18 : 21} color={danger ? DangerColors.foreground : theme.textSecondary} accessible={false} />
    <Text style={[styles.actionLabel, compact && styles.compactActionLabel, { color: danger ? DangerColors.foreground : theme.text }]}>{title}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  skeletonBlock: { borderRadius: 6 },
  skeletonAvatar: { width: 80, height: 80, borderRadius: 40 },
  skeletonIdentityText: { gap: Spacing.two },
  skeletonStat: { gap: 5 },
  skeletonTabs: { flexDirection: 'row', borderBottomWidth: 1 },
  skeletonTab: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  skeletonEdit: { minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  skeletonRow: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  skeletonActions: { flexDirection: 'row', gap: Spacing.two, borderTopWidth: 1, paddingTop: Spacing.three },
  skeletonAction: { flex: 1, height: 42, borderRadius: 12 },
  card: { borderWidth: 1, borderRadius: 12, padding: ScreenLayout.cardPadding },
  summaryCard: { borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  summaryAccent: { height: 7, backgroundColor: BrandColors.primary },
  summaryBody: { padding: ScreenLayout.cardPadding, gap: ScreenLayout.gap },
  summaryIdentity: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 88 },
  summaryIdentityText: { flex: 1, minWidth: 0, gap: Spacing.half },
  summaryNameRow: { flexDirection: 'row', alignItems: 'flex-start', flexWrap: 'wrap', gap: Spacing.one },
  summaryName: { minWidth: 0, flexShrink: 1, fontSize: 18, lineHeight: 24, fontWeight: '700' },
  summaryPosition: { ...TextStyles.body, fontWeight: '600' },
  summaryDepartment: { fontSize: 13, lineHeight: 18 },
  summaryContract: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5,
    borderRadius: 20, paddingHorizontal: Spacing.two, paddingVertical: Spacing.one, maxWidth: 110 },
  summaryContractDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: BrandColors.primary },
  summaryContractLabel: { color: BrandColors.primary, fontSize: 11, fontWeight: '700', flexShrink: 1 },
  summaryDivider: { height: 1 },
  summaryStats: { flexDirection: 'row', gap: Spacing.two },
  summaryStat: { flex: 1, minWidth: 0, borderRadius: 12, paddingHorizontal: Spacing.two, paddingVertical: Spacing.two },
  summaryStatLabel: { fontSize: 12, lineHeight: 17 },
  summaryStatValue: TextStyles.sectionTitle,
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two,
    paddingBottom: Spacing.two, marginBottom: Spacing.two, borderBottomWidth: 1 },
  headingIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, minWidth: 100, ...TextStyles.sectionTitle },
  editButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.one },
  editLabel: { fontSize: 12, lineHeight: 18, fontWeight: '600' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: Spacing.two, paddingVertical: 10 },
  labelGroup: { flexBasis: '40%', flexGrow: 1, flexShrink: 0, minWidth: 80, flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  label: { flexShrink: 1, ...TextStyles.body },
  valueColumn: { flexBasis: '55%', flexGrow: 1, flexShrink: 1, minWidth: 120, alignItems: 'flex-end' },
  value: { maxWidth: '100%', ...TextStyles.body, fontWeight: '600', textAlign: 'right' },
  placeholder: { fontWeight: '400', fontStyle: 'italic' },
  badge: { paddingHorizontal: Spacing.two, paddingVertical: Spacing.half, borderRadius: Spacing.one },
  contractBadge: { borderRadius: Spacing.three },
  action: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.two,
    borderWidth: 1, borderRadius: 12, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  actionLabel: { fontSize: 15, lineHeight: 22, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
  compactAction: { minHeight: 42, gap: Spacing.one, paddingHorizontal: Spacing.two },
  compactActionLabel: { fontSize: 13, lineHeight: 20 },
});
