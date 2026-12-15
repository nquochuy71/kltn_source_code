export const CUSTOMER_STATUS_LABELS: Record<string, string> = {
  LEAD: 'Mới tiếp nhận', REVIEWING: 'Đang rà soát hồ sơ', ACTIVE: 'Đang hoạt động',
  PAUSED: 'Tạm ngưng có thời hạn', CHURNED: 'Ngưng dịch vụ', DISSOLVED: 'Giải thể',
};

export const CONTRACT_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Nháp', ACTIVE: 'Đang hiệu lực', EXPIRED: 'Hết hạn',
  TERMINATED: 'Đã thanh lý', RENEWED: 'Đã tái ký',
};
export const CONTRACT_BILLING_LABELS: Record<string, string> = {
  THANG: 'Tháng', QUY: 'Quý', NAM: 'Năm', VU_VIEC: 'Vụ việc', DINH_KY_THANG: 'Tháng', DINH_KY_QUY: 'Quý', DINH_KY_NAM: 'Năm',
};
export function contractKind(docType: string, contractType: string) {
  return docType === 'PHU_LUC' ? 'Phụ lục' : contractType === 'VU_VIEC' ? 'Vụ việc' : 'Định kỳ';
}

export function lookupDate(value: string | null): string {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value.split('-').reverse().join('/');
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('vi-VN');
}
