import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { leadService } from '@/services/lead.service';
import { openChatAttachment } from '@/services/chat-files';
import { useTheme } from '@/hooks/use-theme';
import { LeadButton, LeadCard, LeadContactButtons, LeadIcon, LeadInput, LeadScreen, LeadStatusBadge, leadContent, leadError, leadMoney } from '@/components/lead-ui';
import { BrandColors } from '@/constants/theme';
import type { LeadDetail } from '@/utils/types';

export default function LeadDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const [lead, setLead] = useState<LeadDetail>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const requestId = useRef(0);
  const load = useCallback(async () => {
    const request = ++requestId.current;
    try {
      if (!id) throw new Error('Không tìm thấy cơ hội.');
      const data = await leadService.detail(id);
      if (request === requestId.current) { setLead(data); setError(''); }
    } catch (cause) {
      if (request === requestId.current) { setLead(undefined); setError(leadError(cause)); }
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [id]);
  useFocusEffect(useCallback(() => {
    void load();
    return () => { requestId.current += 1; };
  }, [load]));
  const action = async (kind: 'note' | 'quote') => {
    if (!id || busy) return;
    setBusy(true);
    try {
      if (kind === 'quote') await openChatAttachment(await leadService.quote(id));
      else { await leadService.note(id, note.trim()); setNote(''); await load(); }
    } catch (cause) { Alert.alert('Không thể hoàn tất', leadError(cause)); }
    finally { setBusy(false); }
  };
  const text = { color: theme.text };
  const muted = { color: theme.textSecondary };
  const heading = { ...text, fontWeight: '700' as const, fontSize: 16 };
  return <LeadScreen title="Chi tiết cơ hội">
    {loading ? <ActivityIndicator style={{ margin: 20 }} /> : !lead ? <View style={leadContent}><Text style={{ color: theme.error }}>{error || 'Không tìm thấy cơ hội.'}</Text><LeadButton label="Thử lại" onPress={() => { setLoading(true); void load(); }} /></View> : <>
      <ScrollView contentContainerStyle={leadContent} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <LeadCard accent>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <LeadIcon icon="briefcase-outline" />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ ...heading, fontSize: 19 }}>{lead.companyName || lead.title}</Text>
              <Text style={muted}>{lead.customerType === 'HO_KINH_DOANH' ? 'Hộ kinh doanh' : 'Doanh nghiệp'}</Text>
            </View>
          </View>
          <LeadStatusBadge status={lead.status} />
          <Text style={text}>MST/CCCD: {lead.taxCode || 'Chưa cập nhật'}</Text>
          {lead.address && <Text style={text}>{lead.address}</Text>}
          {lead.legalRepName && <Text style={text}>Người đại diện pháp luật: {lead.legalRepName}</Text>}
          {lead.taxAgent && <Text style={muted}>Cơ quan thuế: {lead.taxAgent}</Text>}
        </LeadCard>
        <LeadCard title="Người liên hệ" icon="person-outline">
          {[lead.contactName, lead.contactPhone, lead.contactEmail].filter(Boolean).map((value, index) => <Text key={index} style={text}>{value}</Text>)}
          <LeadContactButtons phone={lead.contactPhone} email={lead.contactEmail} />
        </LeadCard>
        <LeadCard title="Dịch vụ dự toán" icon="receipt-outline">
          <View style={{ padding: 12, borderRadius: 10, backgroundColor: theme.brandSurface, gap: 4 }}>
            <Text style={{ ...muted, fontSize: 12 }}>Tổng dự toán</Text>
            <Text style={{ ...heading, fontSize: 22, color: BrandColors.primary }}>{leadMoney(lead.value)}</Text>
          </View>
          {lead.items.length ? lead.items.map(item => <View key={item.id} style={{ gap: 3 }}>
            <Text style={text}>{item.serviceName}</Text>
            <Text style={muted}>{item.quantity} × {item.billingType === 'DINH_KY_THANG' ? 'Tháng' : item.billingType === 'DINH_KY_QUY' ? 'Quý' : item.billingType === 'DINH_KY_NAM' ? 'Năm' : 'Lần'} · {leadMoney(item.amount)}{item.applicablePeriod ? ` · Niên độ ${item.applicablePeriod}` : ''}</Text>
          </View>) : <Text style={muted}>Chưa có báo giá. Hãy lập báo giá trên Web để chia sẻ.</Text>}
        </LeadCard>
        <LeadCard title="Ghi chú và trao đổi" icon="chatbubble-ellipses-outline">
          {lead.note && <Text style={text}>{lead.note}</Text>}
          {lead.notes.map(item => <View key={item.id} style={{ gap: 4, paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: theme.pressedCardBorder }}>
            <Text style={muted}>{item.author || 'Nhân sự'} · {new Date(item.createdAt).toLocaleString('vi-VN')}</Text>
            <Text style={text}>{item.text}</Text>
          </View>)}
          {!lead.note && !lead.notes.length && <Text style={muted}>Chưa có ghi chú.</Text>}
          {lead.canNote && <><LeadInput label="Ghi chú nhanh" placeholder="Nội dung trao đổi với khách" multiline value={note} onChangeText={setNote} maxLength={4000} />
            <View style={{ alignSelf: 'flex-end' }}><LeadButton label="Lưu ghi chú" icon="checkmark" primary disabled={busy || !note.trim()} onPress={() => void action('note')} /></View></>}
        </LeadCard>
      </ScrollView>
      {lead.canQuote && lead.hasQuote && <View style={{ padding: 12, backgroundColor: theme.background, borderTopWidth: 1, borderTopColor: theme.attendanceBorder }}>
        <LeadButton label="Xuất & chia sẻ báo giá" icon="share-outline" primary disabled={busy} onPress={() => void action('quote')} />
      </View>}
    </>}
  </LeadScreen>;
}
