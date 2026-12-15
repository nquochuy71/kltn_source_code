import { useCallback, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { ActivityIndicator, Alert, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ProfilePage, ProfileLoadState, ProfileFeedback } from '@/components/profile-ui';
import { SummaryTiles } from '@/components/SummaryTiles';
import { ProfileOverviewRow } from '@/components/profile-overview-ui';
import { BrandColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { lookupService } from '@/services/lookup.service';
import { CONTRACT_BILLING_LABELS, CONTRACT_STATUS_LABELS, contractKind, lookupDate } from '@/utils/lookup';
import { profileErrorMessage } from '@/utils/profile';
import type { LookupContractDetail, LookupAccess, ChatAttachmentData } from '@/utils/types';
import { LeadButton, LeadCard, LeadIcon, copyContactValue, leadMoney } from '@/components/lead-ui';
import { ContractStatusBadge } from '@/components/contract-summary-ui';
import { downloadChatAttachment, openChatAttachment } from '@/services/chat-files';

export default function LookupContractScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const contractId = typeof id === 'string' ? id : '';
  return <LookupContractContent key={contractId} id={contractId} />;
}

function LookupContractContent({ id }: { id: string }) {
  const theme = useTheme();
  const [data, setData] = useState<LookupContractDetail | null>(null);
  const [access, setAccess] = useState<LookupAccess | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const request = useRef(0);
  const fileBusy = useRef(false);
  const [working, setWorking] = useState(false);
  const [preview, setPreview] = useState<ChatAttachmentData>();
  const actOnFile = async (loadFile: () => Promise<ChatAttachmentData>, action: 'view' | 'save' | 'share') => {
    if (fileBusy.current) return;
    fileBusy.current = true;
    setWorking(true);
    const revision = request.current;
    try {
      const file = await loadFile();
      if (revision !== request.current) return;
      if (action === 'view' && /^image\/(png|jpeg|webp|gif)$/i.test(file.contentType)) setPreview(file);
      else if (action === 'save') {
        if (await downloadChatAttachment(file)) Alert.alert('Đã lưu tài liệu');
      } else await openChatAttachment(file);
    } catch (cause) {
      if (revision === request.current) Alert.alert('Không thể xử lý tài liệu', profileErrorMessage(cause, 'Vui lòng thử lại.'));
    } finally { fileBusy.current = false; setWorking(false); }
  };
  const load = useCallback(async () => {
    const revision = ++request.current;
    setLoading(true);
    try {
      const [contract, permissions] = await Promise.all([lookupService.contract(id), lookupService.access()]);
      if (revision !== request.current) return;
      if (!permissions.contracts) { setData(null); setAccess(permissions); setError('Bạn không còn quyền tra cứu hợp đồng.'); return; }
      setData(contract); setAccess(permissions); setError('');
    } catch (cause) {
      if (revision !== request.current) return;
      if (isAxiosError(cause) && [401, 403, 404].includes(cause.response?.status ?? 0)) { setData(null); setAccess(null); }
      setError(profileErrorMessage(cause, 'Không thể tải hợp đồng.'));
    }
    finally { if (revision === request.current) setLoading(false); }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); return () => { request.current += 1; setPreview(undefined); }; }, [load]));
  const openContract = (contractId: string) => router.push({ pathname: '/lookup/contracts/[id]', params: { id: contractId } });

  return <ProfilePage title={data?.docType === 'PHU_LUC' ? 'Chi tiết phụ lục' : 'Chi tiết hợp đồng'} icon="document-text-outline" back compactHeader refreshing={loading && Boolean(data)} onRefresh={() => { void load(); }}>
    {!data ? <ProfileLoadState loading={loading} error={error} retry={() => { void load(); }} /> : <>
      <ProfileFeedback message={error} error />
      <LeadCard accent>
        <View style={styles.heading}>
          <LeadIcon icon={data.docType === 'PHU_LUC' ? 'layers-outline' : 'document-text-outline'} />
          <Text selectable style={[styles.code, { color: theme.text }]}>{data.contractCode || 'Hợp đồng chưa có số'}</Text>
          {data.contractCode && <LeadButton iconOnly icon="copy-outline" label="Sao chép số hợp đồng" onPress={() => void copyContactValue(data.contractCode!, 'số hợp đồng')} />}
        </View>
        <View style={styles.actions}><ContractStatusBadge contract={data} />
          <Text style={{ color: theme.textSecondary }}>{contractKind(data.docType, data.contractType)}</Text></View>
        <SummaryTiles items={[
          { label: 'Hiệu lực từ', value: lookupDate(data.documentStart) || '—' },
          { label: 'Hiệu lực đến', value: lookupDate(data.documentEnd) || '—' },
        ]} />
        <ProfileOverviewRow label="Dịch vụ" value={data.serviceType || undefined} />
        <ProfileOverviewRow label="Ngày ký" value={lookupDate(data.signedAt)} />
        <ProfileOverviewRow label="Bắt đầu dịch vụ" value={lookupDate(data.serviceStartAt)} />
        <ProfileOverviewRow label="Kết thúc dịch vụ" value={lookupDate(data.serviceEndAt)} />
      </LeadCard>
      <LeadCard title="Khách hàng" icon="business-outline">
        <Pressable accessibilityRole="button" accessibilityLabel={`Xem khách hàng ${data.customer.name}`}
          disabled={!access?.customers} onPress={() => router.push({ pathname: '/lookup/customers/[id]', params: { id: data.customerId } })}
          style={styles.customerLink}>
          <View style={styles.customerName}>
            <Text style={[styles.name, { color: theme.text }]}>{data.customer.name}</Text>
            <Text style={{ color: theme.textSecondary }}>{[data.customer.fileCode, data.customer.taxCode && `MST ${data.customer.taxCode}`].filter(Boolean).join(' · ')}</Text>
          </View>
          {access?.customers ? <Ionicons name="chevron-forward" size={18} color={BrandColors.primary} /> : null}
        </Pressable>
        <ProfileOverviewRow label="Đại diện" value={data.customerRep ?? data.customer.legalRepName ?? undefined} />
      </LeadCard>
      <LeadCard title="Biểu phí và thanh toán" icon="receipt-outline">
        <View style={{ padding: 12, borderRadius: 11, backgroundColor: theme.brandSurface, gap: 5 }}>
          <Text style={{ color: theme.textSecondary, fontSize: 12 }}>{data.recurringNetFee != null ? 'Phí mỗi kỳ trước thuế' : 'Giá trị hợp đồng'}</Text>
          <Text style={{ color: BrandColors.primary, fontSize: 22, fontWeight: '700' }}>
            {(data.recurringNetFee ?? data.value) != null ? leadMoney((data.recurringNetFee ?? data.value)!) : 'Chưa cập nhật'}
          </Text>
        </View>
        <ProfileOverviewRow label="Chu kỳ" value={data.billingCycle ? CONTRACT_BILLING_LABELS[data.billingCycle] ?? data.billingCycle : undefined} />
        {data.recurringNetFee != null && data.value != null && <ProfileOverviewRow label="Giá trị hợp đồng" value={leadMoney(data.value)} />}
        <ProfileOverviewRow label="VAT" value={data.vatPercent == null ? undefined : `${data.vatPercent}%`} />
        {!!data.discountPercent && <ProfileOverviewRow label="Chiết khấu" value={`${data.discountPercent}%`} />}
        {data.paymentTerms && <Text selectable style={{ color: theme.text, lineHeight: 21 }}>{data.paymentTerms}</Text>}
        {data.note && <Text selectable style={{ color: theme.textSecondary }}>{data.note}</Text>}
      </LeadCard>
      <LeadCard title={`Dịch vụ ký kết (${data.items.length})`} icon="list-outline">
        {data.items.length ? data.items.map(item => <View key={item.id} style={[styles.row, { borderColor: theme.attendanceBorder }]}>
          <Text style={[styles.name, { color: theme.text }]}>{item.name}</Text>
          <Text style={{ color: theme.textSecondary }}>{[item.unit, item.period, item.applicablePeriod && `Niên độ ${item.applicablePeriod}`].filter(Boolean).join(' · ')}</Text>
          <Text style={{ color: BrandColors.primary, fontWeight: '700' }}>{item.oldUnitPrice != null ? `${leadMoney(item.oldUnitPrice)} → ` : ''}{leadMoney(item.unitPrice)}</Text>
        </View>) : <Text style={{ color: theme.textSecondary }}>Chưa có dòng dịch vụ.</Text>}
      </LeadCard>
      <LeadCard title="Hợp đồng và phụ lục liên kết" icon="layers-outline">
        {data.parent && <LeadButton icon="arrow-up-outline" label={`Hợp đồng gốc · ${data.parent.contractCode ?? 'Xem chi tiết'}`} onPress={() => openContract(data.parent!.id)} />}
        {data.docType === 'PHU_LUC' && data.addendumContent && <Text selectable style={{ color: theme.text, lineHeight: 21 }}>{data.addendumContent}</Text>}
        {data.appendices.map(item => <Pressable key={item.id} accessibilityRole="button" style={styles.customerLink} onPress={() => openContract(item.id)}>
          <View style={styles.customerName}>
            <Text style={[styles.name, { color: theme.text }]}>{item.contractCode ?? 'Phụ lục chưa có số'}</Text>
            <Text style={{ color: theme.textSecondary }}>{item.accumulateToParent ? 'Bổ sung' : 'Thay thế'} · {CONTRACT_STATUS_LABELS[item.status ?? ''] ?? item.status ?? 'Chưa có trạng thái'}{item.signedAt ? ` · ${lookupDate(item.signedAt)}` : ''}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
        </Pressable>)}
        {!data.parent && !data.appendices.length && <Text style={{ color: theme.textSecondary }}>Chưa có phụ lục.</Text>}
      </LeadCard>
      <LeadCard title="Tài liệu tải lên" icon="folder-open-outline">
        {data.attachments.length ? data.attachments.map(file => <View key={file.id} style={[styles.row, { borderColor: theme.attendanceBorder }]}>
          <Text style={[styles.name, { color: theme.text }]}>{file.originalName}</Text>
          <Text style={{ color: file.resemblesSigned ? theme.success : theme.textSecondary }}>{file.resemblesSigned ? 'Bản ký · Nhận diện theo tên tệp' : 'Tệp đính kèm'} · {lookupDate(file.createdAt)}</Text>
          <View style={styles.actions}>
            <LeadButton icon="eye-outline" label="Mở" disabled={working} onPress={() => void actOnFile(() => lookupService.contractAttachment(id, file), 'view')} />
            <LeadButton icon="download-outline" label="Tải về" disabled={working} onPress={() => void actOnFile(() => lookupService.contractAttachment(id, file), 'save')} />
          </View>
        </View>) : <Text style={{ color: theme.textSecondary }}>Chưa có tài liệu tải lên.</Text>}
      </LeadCard>
      {data.canExport && <LeadCard title="Văn bản mẫu" icon="document-text-outline">
        <View style={styles.actions}>
          <LeadButton icon="download-outline" label="Tải Word" disabled={working} onPress={() => void actOnFile(() => lookupService.contractExport(id, 'docx'), 'save')} />
          <LeadButton icon="download-outline" label="Tải PDF" disabled={working} onPress={() => void actOnFile(() => lookupService.contractExport(id, 'pdf'), 'save')} />
          {Platform.OS !== 'web' && <LeadButton primary icon="share-outline" label="Chia sẻ Word" disabled={working} onPress={() => void actOnFile(() => lookupService.contractExport(id, 'docx'), 'share')} />}
        </View>
        {working && <ActivityIndicator color={BrandColors.primary} />}
      </LeadCard>}
      {preview && <Modal visible onRequestClose={() => setPreview(undefined)} animationType="fade">
        <View style={{ flex: 1, padding: 16, paddingTop: 52, gap: 12, backgroundColor: theme.background }}>
          <LeadButton label="Đóng bản xem trước" onPress={() => setPreview(undefined)} />
          <Text style={{ color: theme.text }}>{preview.name}</Text>
          <Image source={{ uri: `data:${preview.contentType};base64,${preview.base64}` }} cachePolicy="none" contentFit="contain" style={{ flex: 1 }} />
        </View>
      </Modal>}
      {loading ? <ActivityIndicator color={BrandColors.primary} /> : null}
    </>}
  </ProfilePage>;
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  code: { flex: 1, fontSize: 19, lineHeight: 25, fontWeight: '700' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  row: { borderTopWidth: 1, paddingTop: 9, gap: 6 },
  customerLink: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
  customerName: { flex: 1, minWidth: 0, gap: Spacing.one },
  name: { fontSize: 15, lineHeight: 21, fontWeight: '700' },
});
