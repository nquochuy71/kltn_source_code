type Item = {
  serviceCatalogId?: string | null;
  serviceName: string;
  billingType?: string | null;
  note?: string | null;
  status?: string | null;
};

type Catalog = { id: string; code?: string; serviceType?: string | null; taxPeriodType?: string | null };

export function classifyQuoteService(item: Item, catalog?: Catalog) {
  if (catalog?.code === "KT-BCTC-QTN" || catalog?.taxPeriodType === "YEARLY"
    || ["YEARLY", "YEARLY_FINALIZATION"].includes(catalog?.serviceType ?? "")) return "YEARLY";
  if (catalog?.taxPeriodType === "MONTHLY" || catalog?.serviceType === "RECURRING_MONTHLY") return "THANG";
  if (catalog?.taxPeriodType === "QUARTERLY" || catalog?.serviceType === "RECURRING_QUARTERLY") return "QUY";
  if (["ONEOFF", "ONE_OFF"].includes(catalog?.serviceType ?? "")) return "ONEOFF";

  const name = item.serviceName.toLowerCase();
  const billing = `${item.billingType ?? ""} ${item.note ?? ""}`;
  if (billing.includes("DINH_KY_NAM") || /bctc|báo cáo tài chính.*năm|quyết toán.*năm/.test(name)) return "YEARLY";
  if (billing.includes("DINH_KY_THANG") || name.includes("tháng")) return "THANG";
  if (billing.includes("DINH_KY_QUY") || name.includes("quý")) return "QUY";
  if (/ONEOFF|VU_VIEC/.test(billing) || name.includes("vụ việc")) return "ONEOFF";
  return null;
}

export function inferTaxPeriodFromQuoteItems(items: Item[], catalog: Catalog[] = []) {
  const kinds = items.filter((item) => item.status !== "REMOVED")
    .map((item) => classifyQuoteService(item, catalog.find((entry) => entry.id === item.serviceCatalogId)));
  if (kinds.includes("THANG")) return "THANG";
  if (kinds.includes("QUY")) return "QUY";
  if (kinds.length && kinds.every((kind) => kind === "YEARLY" || kind === "ONEOFF")) return "KHONG_AP_DUNG";
  return null;
}
