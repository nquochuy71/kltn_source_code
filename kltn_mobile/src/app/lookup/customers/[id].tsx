import { useCallback, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { ActivityIndicator, Alert, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ProfilePage, ProfileLoadState, ProfileFeedback } from '@/components/profile-ui';
import { ProfileOverviewRow } from '@/components/profile-overview-ui';
import { BrandColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { lookupService } from '@/services/lookup.service';
import { CONTRACT_STATUS_LABELS, lookupDate } from '@/utils/lookup';
import { profileErrorMessage } from '@/utils/profile';
import type { LookupAttachment, LookupCustomerDetail } from '@/utils/types';
import { copyContactValue, LeadButton, LeadCard, LeadContactButtons } from '@/components/lead-ui';
import { CustomerStatusBadge } from '@/components/customer-status-badge';
import { downloadChatAttachment, openChatAttachment } from '@/services/chat-files';

const labels: Record<string, string> = {
  KHAU_TRU: 'Khấu trừ', TRUC_TIEP: 'Trực tiếp', THANG: 'Hàng tháng', QUY: 'Hàng quý', NAM: 'Hàng năm',
  VU_VIEC: 'Vụ việc', KHONG_AP_DUNG: 'Không áp dụng', CHUA_RO: 'Chưa rõ',
};
const display = (value: string | null) => value ? labels[value] ?? value : undefined;
const fileSize = (size: number | null) => size == null ? '' : size >= 1024 * 1024
  ? `${(size / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`;

export default function LookupCustomerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const customerId = typeof id === 'string' ? id : '';
  return <LookupCustomerContent key={customerId} id={customerId} />;
}

function LookupCustomerContent({ id }: { id: string }) {
  const theme = useTheme();
  const [data, setData] = useState<LookupCustomerDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const request = useRef(0);
  const fileRequest = useRef(false);
  const [busyFile, setBusyFile] = useState<string>();
  const [preview, setPreview] = useState<{ uri: string; name: string }>();
  const load = useCallback(async () => {
    const revision = ++request.current;
    setLoading(true);
    try {
      const customer = await lookupService.customer(id);
      if (revision !== request.current) return;
      setData(customer); setError('');
    } catch (cause) {
      if (revision !== request.current) return;
      if (isAxiosError(cause) && [401, 403, 404].includes(cause.response?.status ?? 0)) setData(null);
      setError(profileErrorMessage(cause, 'Không thể tải khách hàng.'));
    } finally { if (revision === request.current) setLoading(false); }
  }, [id]);
  useFocusEffect(useCallback(() => {
    void load();
    return () => { request.current += 1; setPreview(undefined); };
  }, [load]));
  const handleFile = async (attachment: LookupAttachment, intent: 'view' | 'save' | 'share') => {
    if (fileRequest.current) return;
    fileRequest.current = true;
    setBusyFile(attachment.id);
    const revision = request.current;
    try {
      const file = await lookupService.attachment(id, attachment);
      if (request.current !== revision) return;
      if (intent === 'view' && /^image\/(png|jpeg|webp|gif)$/i.test(file.contentType)) {
        setPreview({ uri: `data:${file.contentType};base64,${file.base64}`, name: file.name });
      } else if (intent === 'save') {
        const saved = await downloadChatAttachment(file);
        if (saved) Alert.alert('Đã lưu tài liệu');
      } else await openChatAttachment(file);
    } catch (cause) {
      if (request.current === revision) Alert.alert('Không thể mở tài liệu', profileErrorMessage(cause, 'Hãy kiểm tra quyền xem hoặc thử lại.'));
    } finally {
      fileRequest.current = false;
      setBusyFile(undefined);
    }
  };

  return <ProfilePage title="Hồ sơ khách hàng" back compactHeader refreshing={loading && Boolean(data)} onRefresh={() => { void load(); }}>
    {!data ? <ProfileLoadState loading={loading} error={error} retry={() => { void load(); }} /> : <>
      <ProfileFeedback message={error} error />
      <LeadCard accent>
        <View style={styles.identity}>
          <View style={[styles.icon, { backgroundColor: theme.brandSurface }]}>
            <Ionicons name="business-outline" size={26} color={BrandColors.primary} />
          </View>
          <View style={styles.identityText}>
            <Text selectable style={[styles.name, { color: theme.text }]}>{data.name}</Text>
            <Text style={[styles.secondary, { color: theme.textSecondary }]}>{data.fileCode || 'Chưa có mã khách hàng'}</Text>
          </View>
        </View>
        <View style={styles.actions}>
          <CustomerStatusBadge status={data.serviceStatus} />
          <Text style={[styles.secondary, { color: theme.textSecondary }]}>{data.customerType === 'HO_KINH_DOANH' ? 'Hộ kinh doanh' : 'Doanh nghiệp'}</Text>
        </View>
        {data.taxCode && <View style={[styles.actions, { backgroundColor: theme.attendanceSurface, borderRadius: 10, paddingHorizontal: 10 }]}>
          <Text selectable style={[styles.secondary, { color: theme.text, flex: 1 }]}>MST · {data.taxCode}</Text>
          <LeadButton icon="copy-outline" iconOnly label="Sao chép MST" onPress={() => void copyContactValue(data.taxCode!, 'mã số thuế')} />
        </View>}
      </LeadCard>
      <LeadCard title="Liên hệ và pháp lý" icon="people-outline">
        {data.contacts.map(contact => <View key={contact.id} style={[styles.sectionRow, { borderTopColor: theme.border }]}>
          <Text style={[styles.contractCode, { color: theme.text }]}>{contact.name || 'Người liên hệ'}{contact.id === data.primaryContact?.id ? ' · Liên hệ chính' : ''}</Text>
          <Text selectable style={[styles.secondary, { color: theme.textSecondary }]}>{[contact.title, contact.phone, contact.email].filter(Boolean).join(' · ') || 'Chưa có thông tin liên hệ'}</Text>
          <LeadContactButtons phone={contact.phone} email={contact.email} />
        </View>)}
        <CustomerField label="Đại diện pháp luật" value={[data.legalRepName, data.legalRepTitle].filter(Boolean).join(' · ')} />
        <View style={styles.actions}>
          <View style={{ flex: 1, minWidth: 180 }}><CustomerField label="Địa chỉ" value={data.address} /></View>
          {data.address && <LeadButton icon="copy-outline" iconOnly label="Sao chép địa chỉ" onPress={() => void copyContactValue(data.address!, 'địa chỉ')} />}
        </View>
        <ProfileOverviewRow label="Ngày thành lập" value={lookupDate(data.establishedAt)} />
        <CustomerField label="Ngành nghề" value={data.businessField} />
      </LeadCard>
      <LeadCard title="Kế toán và thuế" icon="calculator-outline">
        <ProfileOverviewRow label="Cơ quan thuế" value={data.taxAgent ?? undefined} />
        <ProfileOverviewRow label="Phương pháp VAT" value={display(data.vatMethod)} />
        <ProfileOverviewRow label="Kỳ kê khai" value={data.taxPeriod === 'THANG' ? 'Theo tháng' : data.taxPeriod === 'QUY' ? 'Theo quý' : display(data.taxPeriod)} />
        <ProfileOverviewRow label="Kỳ bắt đầu" value={data.firstTaxPeriod ?? undefined} />
        <ProfileOverviewRow label="Phần mềm kế toán" value={data.accountingSoft ?? undefined} />
        <ProfileOverviewRow label="Phần mềm hóa đơn" value={data.invoiceSoft ?? undefined} />
        <ProfileOverviewRow label="Lương và BHXH" value={data.hasPayrollBhxh ? 'Có' : 'Không'} />
      </LeadCard>
      <LeadCard title="Nhân sự phụ trách" icon="person-outline">
        <ProfileOverviewRow label="Kế toán phụ trách" value={data.assignee?.name} />
        <ProfileOverviewRow label="Quản lý" value={data.manager?.name} />
        <ProfileOverviewRow label="Người thực hiện" value={data.executor?.name} />
      </LeadCard>
      <LeadCard title={`Dịch vụ (${data.services.length})`} icon="layers-outline">
        {data.services.length ? data.services.map(service => <View key={service.id} style={[styles.sectionRow, { borderTopColor: theme.border }]}>
          <Text style={[styles.contractCode, { color: theme.text }]}>{service.serviceCatalog.name}</Text>
          <View style={styles.actions}><CustomerStatusBadge status={service.status} service />
            <Text style={[styles.secondary, { color: theme.textSecondary }]}>{display(service.billingCycle)}</Text></View>
          {service.note && <Text style={[styles.secondary, { color: theme.textSecondary }]}>{service.note}</Text>}
        </View>) : <Text style={{ color: theme.textSecondary }}>Chưa có dịch vụ.</Text>}
      </LeadCard>
      {data.canViewContracts ? <LeadCard title={`Hợp đồng liên quan (${data.contracts.length})`} icon="document-text-outline">
        {data.contracts.length ? data.contracts.map(contract => <Pressable key={contract.id} accessibilityRole="button"
          accessibilityLabel={`Xem hợp đồng ${contract.contractCode || 'chưa có số'}`}
          onPress={() => router.push({ pathname: '/lookup/contracts/[id]', params: { id: contract.id } })}
          style={[styles.contract, { borderBottomColor: theme.backgroundElement }]}>
          <View style={styles.contractText}>
            <Text style={[styles.contractCode, { color: theme.text }]}>{contract.contractCode || 'Hợp đồng chưa có số'}</Text>
            <Text style={[styles.secondary, { color: theme.textSecondary }]}>
              {CONTRACT_STATUS_LABELS[contract.status || ''] || contract.status || 'Chưa có trạng thái'}
              {contract.serviceStartAt ? ` · Từ ${lookupDate(contract.serviceStartAt)}` : ''}
              {contract.serviceEndAt ? ` đến ${lookupDate(contract.serviceEndAt)}` : ''}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
        </Pressable>) : <Text style={[styles.secondary, { color: theme.textSecondary }]}>Chưa có hợp đồng.</Text>}
      </LeadCard> : null}
      <LeadCard title={`Tài liệu (${data.attachments.length})`} icon="folder-open-outline">
        {data.attachments.length ? data.attachments.map(attachment => <View key={attachment.id} style={[styles.sectionRow, { borderTopColor: theme.border }]}>
          <View style={styles.actions}>
            <Ionicons name={attachment.contentType?.startsWith('image/') ? 'image-outline' : 'document-text-outline'} size={20} color={BrandColors.primary} />
            <Text selectable style={[styles.contractCode, { color: theme.text, flex: 1 }]}>{attachment.originalName}</Text>
          </View>
          <Text style={[styles.secondary, { color: theme.textSecondary }]}>{[fileSize(attachment.size), lookupDate(attachment.createdAt)].filter(Boolean).join(' · ')}</Text>
          <View style={styles.actions}>
            <LeadButton icon="eye-outline" label="Xem" disabled={!!busyFile} onPress={() => void handleFile(attachment, 'view')} />
            <LeadButton icon="download-outline" label="Tải về" disabled={!!busyFile} onPress={() => void handleFile(attachment, 'save')} />
            {Platform.OS !== 'web' && <LeadButton icon="share-outline" label="Chia sẻ" disabled={!!busyFile} onPress={() => void handleFile(attachment, 'share')} />}
            {busyFile === attachment.id && <ActivityIndicator color={BrandColors.primary} />}
          </View>
        </View>) : <Text style={{ color: theme.textSecondary }}>Chưa có tài liệu hồ sơ.</Text>}
      </LeadCard>
      {preview && <Modal visible onRequestClose={() => setPreview(undefined)} animationType="fade">
        <View style={{ flex: 1, backgroundColor: theme.background, padding: 16, paddingTop: 52, gap: 12 }}>
          <LeadButton label="Đóng bản xem trước" onPress={() => setPreview(undefined)} />
          <Text style={{ color: theme.text }}>{preview.name}</Text>
          <Image source={{ uri: preview.uri }} cachePolicy="none" contentFit="contain" style={{ flex: 1 }} />
        </View>
      </Modal>}
      {loading ? <ActivityIndicator color={BrandColors.primary} /> : null}
    </>}
  </ProfilePage>;
}

function CustomerField({ label, value }: { label: string; value: string | null }) {
  const theme = useTheme();
  return <View style={{ gap: 3 }}>
    <Text style={{ color: theme.textSecondary, fontSize: 12 }}>{label}</Text>
    <Text selectable style={{ color: theme.text, fontSize: 14, lineHeight: 20 }}>{value || 'Chưa cập nhật'}</Text>
  </View>;
}

const styles = StyleSheet.create({
  identity: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  icon: { width: 52, height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  identityText: { flex: 1, minWidth: 0, gap: Spacing.one },
  name: { fontSize: 19, lineHeight: 25, fontWeight: '700' },
  secondary: { fontSize: 13, lineHeight: 19 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  sectionRow: { borderTopWidth: 1, paddingVertical: 10, gap: 7 },
  contract: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.three, borderBottomWidth: 1 },
  contractText: { flex: 1, minWidth: 0, gap: Spacing.one },
  contractCode: { fontSize: 14, fontWeight: '700' },
});
