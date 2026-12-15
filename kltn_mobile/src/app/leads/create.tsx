import { useEffect, useRef, useState } from 'react';
import { router, type Href } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { leadService } from '@/services/lead.service';
import { useTheme } from '@/hooks/use-theme';
import { LeadButton, LeadCard, LeadInput, LeadScreen, leadContent, leadError } from '@/components/lead-ui';
import type { LeadDraft, LeadTaxCheck } from '@/utils/types';

const sources = ['Website Lead', 'Giới thiệu (Referral)', 'Sự kiện Doanh nghiệp', 'Cold Call', 'Truyền thống', 'Khác'];
const validTax = (value: string) => /^(?:\d{10}|\d{12}|\d{13})$/.test(value);
export default function CreateLeadScreen() {
  const theme = useTheme();
  const [form, setForm] = useState<LeadDraft>({ customerType: 'DOANH_NGHIEP', companyName: '', contactPhone: '' });
  const [checked, setChecked] = useState<{ code: string; result: LeadTaxCheck }>();
  const [lookupError, setLookupError] = useState('');
  const [warning, setWarning] = useState('');
  const [saveError, setSaveError] = useState('');
  const [busy, setBusy] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const taxCode = form.taxCode ?? '';
  const currentTax = useRef('');
  const match = checked?.code === taxCode ? checked.result : undefined;
  const update = (field: keyof LeadDraft, value: string) => setForm(current => ({ ...current, [field]: value }));

  useEffect(() => {
    if (!validTax(taxCode)) return;
    let active = true;
    const timer = setTimeout(() => {
      void leadService.checkTax(taxCode).then(result => { if (active) setChecked({ code: taxCode, result }); })
        .catch(cause => { if (active) setLookupError(leadError(cause)); });
    }, 400);
    return () => { active = false; clearTimeout(timer); };
  }, [taxCode]);

  const lookup = async () => {
    if (lookingUp || !validTax(taxCode)) return;
    setLookingUp(true);
    setLookupError('');
    setWarning('');
    try {
      const result = await leadService.lookupTax(taxCode);
      if (currentTax.current !== taxCode) return;
      setForm(current => ({ ...current, companyName: result.name || current.companyName,
        legalRepName: result.legalRep || current.legalRepName, address: result.address || current.address,
        taxAgent: result.taxDepartment || current.taxAgent }));
      setWarning(result.warning ?? '');
    } catch (cause) {
      if (currentTax.current === taxCode) setLookupError(leadError(cause));
    } finally { setLookingUp(false); }
  };
  const loadCustomer = () => {
    const customer = match?.customer;
    if (!customer) return;
    const contact = customer.contacts[0];
    setForm(current => ({ ...current, linkedCustomerId: customer.id, customerType: customer.customerType,
      companyName: customer.name, legalRepName: customer.legalRepName ?? '', address: customer.address ?? '',
      taxAgent: customer.taxAgent ?? '', contactName: contact?.name ?? current.contactName,
      contactPhone: contact?.phone ?? current.contactPhone, contactEmail: contact?.email ?? current.contactEmail }));
  };
  const save = async () => {
    if (busy || match?.hasOpenLead) return;
    setSaveError('');
    setBusy(true);
    try {
      const result = await leadService.create({ ...form, taxCode: taxCode || undefined });
      router.replace({ pathname: '/leads/[id]', params: { id: result.id } } as Href);
    } catch (cause) { setSaveError(leadError(cause)); }
    finally { setBusy(false); }
  };
  return <LeadScreen title="Tiếp nhận cơ hội">
    <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={leadContent}>
      <LeadCard title="Thông tin pháp lý" icon="business-outline" accent>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <LeadButton chip label="Doanh nghiệp" selected={form.customerType === 'DOANH_NGHIEP'} onPress={() => update('customerType', 'DOANH_NGHIEP')} />
          <LeadButton chip label="Hộ kinh doanh" selected={form.customerType === 'HO_KINH_DOANH'} onPress={() => update('customerType', 'HO_KINH_DOANH')} />
        </View>
        <LeadInput label="MST / CCCD chủ hộ" keyboardType="number-pad" value={taxCode} maxLength={24} onChangeText={value => {
          const code = value.replace(/[^\d]/g, '');
          currentTax.current = code;
          setLookupError('');
          setWarning('');
          setForm(current => ({ ...current, taxCode: code, linkedCustomerId: undefined }));
        }} />
        <View style={{ alignSelf: 'flex-start' }}><LeadButton icon="search-outline" label={lookingUp ? 'Đang tra cứu…' : 'Tra cứu thuế'} disabled={lookingUp || !validTax(taxCode)} onPress={() => void lookup()} /></View>
        {!!lookupError && <Text style={{ color: theme.error }}>{lookupError}</Text>}
        {!!warning && <Text accessibilityRole="alert" style={{ color: theme.warning, backgroundColor: theme.warningSurface, padding: 10, borderRadius: 8 }}>{warning}</Text>}
        {match?.hasOpenLead && <Text accessibilityRole="alert" style={{ color: theme.error }}>MST/CCCD này đã có cơ hội bán hàng đang mở.</Text>}
        {match?.customer && <>
          <Text style={{ color: theme.text }}>Khách hàng cũ: {match.customer.name}{match.customer.fileCode ? ` · ${match.customer.fileCode}` : ''}</Text>
          <LeadButton label={form.linkedCustomerId ? 'Đã nạp hồ sơ khách hàng' : 'Nạp thông tin khách hàng'} disabled={!!form.linkedCustomerId} onPress={loadCustomer} />
        </>}
        <LeadInput label="Tên công ty / hộ kinh doanh *" value={form.companyName} onChangeText={value => update('companyName', value)} maxLength={200} />
        <LeadInput label="Người đại diện pháp luật" value={form.legalRepName} onChangeText={value => update('legalRepName', value)} maxLength={255} />
        <LeadInput label="Địa chỉ" value={form.address} onChangeText={value => update('address', value)} maxLength={500} />
        <LeadInput label="Cơ quan thuế" value={form.taxAgent} onChangeText={value => update('taxAgent', value)} maxLength={255} />
      </LeadCard>
      <LeadCard title="Thông tin liên hệ" icon="person-outline">
        <LeadInput label="Người liên hệ" value={form.contactName} onChangeText={value => update('contactName', value)} maxLength={255} />
        <LeadInput label="Số điện thoại *" keyboardType="phone-pad" value={form.contactPhone} onChangeText={value => update('contactPhone', value)} maxLength={16} />
        <LeadInput label="Email liên hệ" keyboardType="email-address" autoCapitalize="none" value={form.contactEmail} onChangeText={value => update('contactEmail', value)} maxLength={255} />
      </LeadCard>
      <LeadCard title="Nguồn và ghi chú" icon="chatbox-ellipses-outline">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {sources.map(source => <LeadButton chip key={source} label={source} selected={(form.source || 'Truyền thống') === source} onPress={() => update('source', source)} />)}
        </View>
        <LeadInput label="Ghi chú ban đầu" multiline value={form.note} onChangeText={value => update('note', value)} maxLength={4000} />
      </LeadCard>
      {!!saveError && <Text accessibilityRole="alert" style={{ color: theme.error }}>{saveError}</Text>}
    </ScrollView>
    <View style={{ padding: 12, backgroundColor: theme.background, borderTopWidth: 1, borderTopColor: theme.attendanceBorder }}>
      <LeadButton icon="checkmark" label={busy ? 'Đang lưu…' : 'Lưu cơ hội'} primary disabled={busy || !!match?.hasOpenLead || !form.companyName.trim() || !form.contactPhone.trim()} onPress={() => void save()} />
    </View>
  </LeadScreen>;
}
