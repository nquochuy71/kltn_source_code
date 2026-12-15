"use client";

import { addContractMonths } from "./lifecycle";
import { suggestedRecurringFee } from "./recurring-fee";
import { contractTotals } from "./totals";
import { ContractFormActions } from "./ContractFormActions";
import { useReportContractEditor } from "./ContractEditorState";
import { contractCompletionWarning, contractDateErrors } from "./date-validation";
import { contractRequiredErrors, type RequiredContractField } from "./required-fields";

import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  Plus,
  Trash2,
  FileText,
  Save,
  Lock,
  RefreshCw,
  X,
  UploadCloud,
} from "lucide-react";
import { ComboSelect } from "@/components/common/ComboSelect";
import { MoneyInput } from "@/components/common/MoneyInput";
import { ServiceLineInput } from "@/components/ui/service-line-input";
import { readVietnameseMoney, groupDot } from "@/lib/money-words";
import { VAT_OPTIONS } from "./constants";
import {
  saveContractAction,
  getCustomerUncontractedServicesAction,
  generateDocAction,
  updateContractNoteAction,
  getAddendumBaseAction,
  getAddendumChoicesAction,
  suggestContractCodeAction,
  uploadContractFilesAction,
} from "./actions";

import { DateField, MonthField } from "@/components/ui/date-field";
import {

  MAX_FILES_PER_BATCH,
  MAX_FILE_SIZE_MB,
  MAX_FILE_SIZE_BYTES,
  formatBytes,
} from "@/lib/storage/constants";

export type CustomerOpt = {
  id: string;
  name: string;
  fileCode: string | null;
  address: string | null;
  taxCode: string | null;
  legalRepName: string | null;
  legalRepTitle: string | null;
  customerType: string;
};

export type ServiceCatalogOpt = {
  id: string;
  code: string;
  name: string;
  category?: string;
  basePrice: bigint | number | string;
  unit: string | null;
  active?: boolean;
  serviceType?: string | null;
  taxPeriodType?: string | null;
};

type ItemRow = {
  scopeIncluded?: string | null;
  scopeExcluded?: string | null;
  documentVolume?: string | null;
  applicablePeriod?: string | null;
  name: string;
  unit: string;
  period: string;
  unitPrice: string;
  oldUnitPrice?: string;
  oldVatPercent?: number;
  newVatPercent?: number;
  serviceCatalogId?: string | null;
};

export type ContractInitial = {
  id?: string;
  updatedAt?: string;
  customerId?: string;
  docType?: string;
  contractType?: string;
  templateKind?: string;
  status?: string;
  contractCode?: string | null;
  abbr?: string | null;
  vatPercent?: number | null;
  discountPercent?: number | null;
  billingCycle?: string | null;
  recurringNetFee?: string | null;
  paymentTerms?: string | null;
  signedAt?: string;
  effectiveAt?: string;
  serviceStartAt?: string;
  serviceEndAt?: string;
  employeeRange?: string | null;
  expireAt?: string;
  customerRep?: string | null;
  customerRepGender?: string | null;
  customerRepTitle?: string | null;
  partyAPhone?: string | null;
  dhpEntity?: string | null;
  note?: string | null;
  refContractNo?: string | null;
  refContractDate?: string;
  addendumContent?: string | null;
  accumulateToParent?: boolean;
  parentContractId?: string | null;
  items?: ItemRow[];
};

const inputCls =
  "w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2 text-xs md:text-sm focus:border-brand-500 focus:outline-none dark:text-zinc-50 transition-colors";

const lineInputCls = "min-h-9 w-full min-w-0 rounded border border-transparent bg-transparent px-2 py-2 text-sm text-zinc-900 transition-colors hover:border-zinc-200 focus:border-brand-500 focus:bg-white focus:outline-none disabled:border-transparent disabled:text-zinc-900 disabled:opacity-100 disabled:hover:border-transparent";

function RequiredMark() {
  return <span aria-hidden="true" className="ml-1 font-bold text-red-600">*</span>;
}

function ContractFieldError({ id, message }: { id: string; message?: string }) {
  return message ? <p id={id} className="mt-1 text-xs text-red-600">{message}</p> : null;
}

export function ContractForm({
  customers,
  initial,
  defaultDraftDate = "",
  locked = false,
  canExport = false,
  noteOnly = false,
  serviceCatalogs = [],
  actionsTargetId,
}: {
  customers: CustomerOpt[];
  initial?: ContractInitial;
  defaultDraftDate?: string;
  locked?: boolean;
  canExport?: boolean;
  noteOnly?: boolean;
  serviceCatalogs?: ServiceCatalogOpt[];
  actionsTargetId?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [id] = useState(initial?.id ?? "");

  const [customerId, setCustomerId] = useState(initial?.customerId ?? "");
  const [docType, setDocType] = useState(initial?.docType ?? "HOP_DONG");
  const [parentChoices, setParentChoices] = useState<Array<{ id: string; contractCode: string | null }>>([]);
  const [contractType, setContractType] = useState(initial?.contractType ?? "DINH_KY");
  const templateKind = docType === "PHU_LUC" ? "addendum" : contractType === "VU_VIEC" ? "oneoff" : "company";
  const [contractCode, setContractCode] = useState(initial?.contractCode ?? "");
  const [uploadFiles, setUploadFiles] = useState<File[]>([]);
  const codeTouched = useRef(!!initial?.contractCode);
  const [vatPercent, setVatPercent] = useState<number>(initial?.vatPercent ?? 8);
  const [discountPercent, setDiscountPercent] = useState(initial?.discountPercent ?? 0);
  const [billingCycle, setBillingCycle] = useState(initial?.billingCycle ?? "");
  const [recurringNetFee, setRecurringNetFee] = useState<string | null>(initial?.recurringNetFee ?? null);
  const [paymentTerms, setPaymentTerms] = useState(initial?.paymentTerms ?? "");
  const [signedAt, setSignedAt] = useState(initial?.signedAt || defaultDraftDate);
  const [effectiveAt, setEffectiveAt] = useState(initial?.effectiveAt || defaultDraftDate);
  const [serviceStartAt, setServiceStartAt] = useState(initial?.serviceStartAt ?? "");
  const [serviceEndAt, setServiceEndAt] = useState(initial?.serviceEndAt ?? "");
  const employeeRange = initial?.employeeRange ?? "";
  const [expireAt, setExpireAt] = useState(initial?.expireAt ?? "");
  const [triedSave, setTriedSave] = useState(false);
  const dateId = useId();
  const dateErrors = contractDateErrors({ docType, contractType, effectiveAt, expireAt, serviceStartAt, serviceEndAt });
  const completionWarning = contractCompletionWarning({ docType, contractType, effectiveAt, expireAt, serviceStartAt, serviceEndAt });
  const [customerRep, setCustomerRep] = useState(() => initial?.customerRep
    ?? (!id ? customers.find((customer) => customer.id === initial?.customerId)?.legalRepName ?? "" : ""));
  const [customerRepGender, setCustomerRepGender] = useState(
    initial?.customerRepGender ?? "Ông"
  );
  const [customerRepTitle, setCustomerRepTitle] = useState(
    initial?.customerRepTitle ?? ""
  );
  const [partyAPhone, setPartyAPhone] = useState(initial?.partyAPhone ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [savedNote, setSavedNote] = useState<string | null>(initial?.note ?? null);
  const hasNoteChanges = note.trim() !== (savedNote ?? "").trim();

  const [refContractNo, setRefContractNo] = useState(initial?.refContractNo ?? "");
  const [refContractDate, setRefContractDate] = useState(initial?.refContractDate ?? "");
  const [parentContractId, setParentContractId] = useState(initial?.parentContractId ?? "");
  const [addendumContent, setAddendumContent] = useState(initial?.addendumContent ?? "");
  const [accumulateToParent, setAccumulateToParent] = useState(
    initial?.accumulateToParent ?? false
  );

  const [items, setItems] = useState<ItemRow[]>(initial?.items ?? []);
  const [focusLine, setFocusLine] = useState<number | null>(null);

  const isAddendum = docType === "PHU_LUC";
  const [serviceSuggestions, setServiceSuggestions] = useState<{
    customerId: string; type: string;
    rows: NonNullable<Extract<Awaited<ReturnType<typeof getCustomerUncontractedServicesAction>>, { ok: true }>["data"]>;
  }>();
  useEffect(() => {
    if (id || isAddendum || !customerId) return;
    let current = true;
    const type = contractType === "VU_VIEC" ? "VU_VIEC" : "DINH_KY";
    void getCustomerUncontractedServicesAction(customerId, type).then((result) => {
      if (!current) return;
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setServiceSuggestions({ customerId, type, rows: result.data ?? [] });
      setItems((existing) => existing.some((item) => item.name.trim()) ? existing
        : result.data?.some((row) => !row.reserved)
          ? result.data.filter((row) => !row.reserved) : existing);
    });
    return () => { current = false; };
  }, [id, isAddendum, customerId, contractType]);
  const isPriceAddendum = isAddendum && !accumulateToParent;
  const cust = customers.find((c) => c.id === customerId);
  const disabled = locked || noteOnly;
  const annualCatalogIds = useMemo(() => new Set(serviceCatalogs
    .filter((catalog) => catalog.serviceType === "YEARLY" || catalog.code === "KT-BCTC-QTN")
    .map((catalog) => catalog.id)), [serviceCatalogs]);
  const requiredErrors = contractRequiredErrors({ customerId, customerRep, docType, contractType, signedAt, effectiveAt,
    expireAt, serviceStartAt, serviceEndAt, parentContractId, addendumContent, items });
  const missingPrice = items.findIndex((item) => !item.unitPrice.trim());
  const missingYear = items.find((item) => item.serviceCatalogId && annualCatalogIds.has(item.serviceCatalogId)
    && !/^\d{4}$/.test(item.applicablePeriod ?? ""));
  if (!requiredErrors.items && missingPrice >= 0) requiredErrors.items = `Nhập đơn giá dịch vụ ở dòng ${missingPrice + 1}.`;
  if (!requiredErrors.items && missingYear) requiredErrors.items = `Nhập niên độ cho “${missingYear.name}”.`;
  const formErrors = { ...requiredErrors, ...dateErrors };
  const visibleErrors: Partial<Record<RequiredContractField, string>> = triedSave ? formErrors : dateErrors;
  const describedBy = (field: RequiredContractField) => visibleErrors[field] ? `${dateId}-${field}-error` : undefined;
  const dateErrorProps = (field: "signedAt" | keyof typeof dateErrors) => ({
    id: `${dateId}-${field}`,
    invalid: Boolean(visibleErrors[field]),
    describedBy: describedBy(field) ?? (field === "serviceEndAt" && completionWarning ? `${dateId}-completion-warning` : undefined),
  });
  const feeSuggestion = contractType === "DINH_KY" ? suggestedRecurringFee(items.filter((item) => item.name.trim() && ["Tháng", "Quý", "Năm"].includes(item.unit)), billingCycle) : null;
  const feeValue = recurringNetFee ?? (!id && (effectiveAt || serviceStartAt) ? feeSuggestion?.toString() ?? "" : "");

  useEffect(() => {
    if (!customerId || docType !== "PHU_LUC" || id) return;
    let active = true;
    getAddendumChoicesAction(customerId).then((result) => {
      if (active && result.ok) setParentChoices(result.data ?? []);
    });
    return () => { active = false; };
  }, [customerId, docType, id]);

  const baseRequest = useRef(0);
  function applyBasePricing(base: { items: ItemRow[]; billingCycle: string | null; vatPercent: number | null; contractType: string }) {
    setItems(base.items);
    setContractType(base.contractType);
    if (!id) setBillingCycle(base.billingCycle ?? "");
    if (base.vatPercent != null) setVatPercent(base.vatPercent);
    setRecurringNetFee(null);
  }

  async function selectParent(parentId: string, loadPricing = isPriceAddendum) {
    const request = ++baseRequest.current;
    setParentContractId(parentId);
    if (!parentId) return;
    const result = await getAddendumBaseAction(customerId, parentId, effectiveAt || undefined);
    if (request !== baseRequest.current) return;
    if (!result.ok || !result.data) { toast.error("Không tìm thấy hợp đồng gốc đang hiệu lực."); return; }
    const base = result.data;
    setRefContractNo(base.refContractNo);
    setRefContractDate(base.refContractDate);
    setContractCode(base.addendumNo);
    setCustomerRep(base.customerRep);
    setCustomerRepGender(base.customerRepGender);
    setCustomerRepTitle(base.customerRepTitle);
    setPartyAPhone(base.partyAPhone);
    setContractType(base.contractType);
    if (loadPricing) applyBasePricing(base);
  }

  const repTitleDefault = (custType?: string) => (custType === "HO_KINH_DOANH" ? "Chủ hộ" : "Giám đốc");


  const availableCatalog = useMemo(() => serviceCatalogs.filter((catalog) => catalog.active !== false &&
    (contractType !== "VU_VIEC" || isAddendum || annualCatalogIds.has(catalog.id) ||
      !["Tháng", "Quý", "Năm"].includes(catalog.unit ?? ""))),
  [serviceCatalogs, contractType, isAddendum, annualCatalogIds]);

  useEffect(() => {
    if (codeTouched.current || isAddendum || !customerId) return;
    let active = true;
    suggestContractCodeAction(customerId).then((res) => {
      if (active && res.ok && res.data && !codeTouched.current) {
        setContractCode(res.data);
      }
    });
    return () => {
      active = false;
    };
  }, [customerId, isAddendum]);


  const totals = useMemo(() => {
    const withAmt = items.map((it) => {
      const p = parseInt(it.period, 10);
      const qty = Number.isFinite(p) && p > 0 ? p : 1;
      const price = BigInt(it.unitPrice || "0");
      return price * BigInt(qty);
    });
    const pricing = contractTotals(withAmt.reduce((s, a) => s + a, 0n), vatPercent, discountPercent);
    return { amounts: withAmt, net: pricing.subtotal, discount: pricing.discountAmount,
      vat: pricing.vatFee, gross: pricing.grossFee, words: readVietnameseMoney(pricing.grossFee) };
  }, [items, vatPercent, discountPercent]);

  function updateItem(i: number, patch: Partial<ItemRow>) {
    setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));
  }

  function handleSelectCatalogItem(selected: ServiceCatalogOpt, index: number): boolean {
    if (disabled) return false;
    if (items[index].serviceCatalogId === selected.id) {
      updateItem(index, { name: selected.name });
      return true;
    }
    const price = selected.basePrice.toString();
    const annual = selected.serviceType === "YEARLY" || selected.code === "KT-BCTC-QTN";
    const unit = annual ? "Lần" : selected.unit || (contractType === "VU_VIEC" ? "Lần" : "Tháng");

    const newItem: ItemRow = {
      name: selected.name,
      unit: unit,
      period: "1",
      unitPrice: price,
      serviceCatalogId: selected.id,
      ...(isPriceAddendum
        ? { oldUnitPrice: "", oldVatPercent: vatPercent, newVatPercent: vatPercent }
        : {}),
    };

    updateItem(index, { ...newItem, applicablePeriod: undefined });
    return true;
  }

  function handleAddLine() {
    if (disabled) return;
    setFocusLine(items.length);
    setItems((prev) => [
      ...prev,
      {
        name: "",
        unit: contractType === "VU_VIEC" ? "Lần" : "Tháng",
        period: "1",
        unitPrice: "",
        serviceCatalogId: null,
        ...(isPriceAddendum
          ? { oldUnitPrice: "", oldVatPercent: vatPercent, newVatPercent: vatPercent }
          : {}),
      },
    ]);
  }

  function removeItem(i: number) {
    if (disabled) return;
    setFocusLine(null);
    setItems((prev) => prev.filter((_, idx) => idx !== i));
  }

  function onPickCustomer(cid: string) {
    if (cid === customerId || id || disabled) return;
    const request = ++baseRequest.current;
    setCustomerId(cid);
    setItems([]);
    setBillingCycle("");
    setRecurringNetFee(null);
    setParentContractId("");
    setParentChoices([]);
    setRefContractNo("");
    setRefContractDate("");
    const picked = customers.find((c) => c.id === cid);
    if (isAddendum) {
      if (cid) {
        getAddendumBaseAction(cid, undefined, effectiveAt || undefined).then((r) => {
          if (request !== baseRequest.current || !r.ok || !r.data) return;
          const b = r.data;
          setParentContractId(b.parentId);
          setRefContractNo(b.refContractNo);
          setRefContractDate(b.refContractDate);
          setCustomerRep(b.customerRep);
          setCustomerRepGender(b.customerRepGender);
          setCustomerRepTitle(b.customerRepTitle);
          setPartyAPhone(b.partyAPhone);
          setContractCode(b.addendumNo);
          if (isPriceAddendum) applyBasePricing(b);
        });
      }
      return;
    }
    if (picked) {
      setCustomerRep(picked.legalRepName ?? "");
      setCustomerRepTitle(picked.legalRepTitle || repTitleDefault(picked.customerType));
      // Tự động gợi ý mã hợp đồng mới nếu chưa nhập tay
      if (!codeTouched.current) {
        suggestContractCodeAction(cid).then((res) => {
          if (res.ok && res.data && !codeTouched.current) {
            setContractCode(res.data);
          }
        });
      }
    }
  }

  function handleSyncFromCustomer() {
    if (!cust) return;
    if (cust.legalRepName && cust.legalRepName.trim()) {
      setCustomerRep(cust.legalRepName.trim());
      setCustomerRepTitle(cust.legalRepTitle?.trim() || repTitleDefault(cust.customerType));
      toast.success(
        `Đã đồng bộ Người đại diện từ Hồ sơ Khách hàng: ${cust.legalRepName.trim()}`
      );
    } else {
      toast.warning(
        "Hồ sơ Khách hàng chưa có thông tin Người đại diện pháp luật. Vui lòng cập nhật tại trang Hồ sơ Khách hàng trước."
      );
    }
  }

  function buildFormData(): FormData {
    const fd = new FormData();
    if (id) fd.set("id", id);
    fd.set("customerId", customerId);
    fd.set("docType", docType);
    fd.set("contractType", contractType);
    fd.set("templateKind", templateKind);
    fd.set("contractCode", contractCode ?? "");
    fd.set("abbr", "");
    fd.set("vatPercent", String(vatPercent));
    fd.set("discountPercent", String(discountPercent));
    if (!id && contractType === "DINH_KY") {
      if (billingCycle) fd.set("billingCycle", billingCycle);
      if (feeValue) fd.set("recurringNetFee", feeValue);
    }
    fd.set("paymentTerms", paymentTerms);
    fd.set("signedAt", signedAt);
    fd.set("effectiveAt", effectiveAt);
    fd.set("serviceStartAt", serviceStartAt);
    fd.set("serviceEndAt", serviceEndAt);
    fd.set("employeeRange", employeeRange ?? "");
    fd.set("expireAt", expireAt);
    fd.set("customerRep", customerRep ?? "");
    fd.set("customerRepGender", customerRepGender ?? "");
    fd.set(
      "customerRepTitle",
      customerRepTitle ?? (cust?.customerType === "HO_KINH_DOANH" ? "Chủ hộ" : "Giám đốc")
    );
    fd.set("partyAPhone", partyAPhone ?? "");
    fd.set("note", note ?? "");
    fd.set("refContractNo", refContractNo ?? "");
    fd.set("refContractDate", refContractDate);
    fd.set("addendumContent", addendumContent ?? "");
    fd.set("parentContractId", parentContractId ?? "");
    fd.set("accumulateToParent", String(accumulateToParent));
    fd.set(
      "items",
      JSON.stringify(
        items
          .filter((it) => it.name.trim())
          .map((it) => ({
            name: it.name,
            unit: it.unit,
            period: it.period,
            unitPrice: it.unitPrice,
            serviceCatalogId: it.serviceCatalogId || null,
            applicablePeriod: it.applicablePeriod || null,
            scopeIncluded: it.scopeIncluded ?? null,
            scopeExcluded: it.scopeExcluded ?? null,
            documentVolume: it.documentVolume ?? null,
            ...(isPriceAddendum
              ? {
                  oldUnitPrice: it.oldUnitPrice ?? "",
                  oldVatPercent: it.oldVatPercent ?? 8,
                  newVatPercent: it.newVatPercent ?? 8,
                }
              : {}),
          }))
      )
    );
    return fd;
  }

  const formSnapshot = JSON.stringify([...buildFormData().entries(), ["draftItems", items]]);
  const [savedSnapshot, setSavedSnapshot] = useState(() => {
    if (!id || !defaultDraftDate) return formSnapshot;
    // Suggested dates in an existing draft must be saved before activation.
    const savedData = buildFormData();
    savedData.set("signedAt", initial?.signedAt ?? "");
    savedData.set("effectiveAt", initial?.effectiveAt ?? "");
    return JSON.stringify([...savedData.entries(), ["draftItems", items]]);
  });
  const [savedRevision, setSavedRevision] = useState(initial?.updatedAt ?? "");
  const waitingForSavedData = !!savedRevision && (!initial?.updatedAt || initial.updatedAt < savedRevision);
  useReportContractEditor("contract", noteOnly ? hasNoteChanges : formSnapshot !== savedSnapshot || uploadFiles.length > 0, pending || waitingForSavedData);


  function handleAddFiles(newFiles: File[]) {
    const combined = [...uploadFiles, ...newFiles];
    if (combined.length > MAX_FILES_PER_BATCH) {
      toast.error(
        `Chỉ được chọn tối đa ${MAX_FILES_PER_BATCH} tệp (bạn đang chọn ${combined.length} tệp)`
      );
      return;
    }
    const oversized = newFiles.find((f) => f.size > MAX_FILE_SIZE_BYTES);
    if (oversized) {
      toast.error(
        `Tệp "${oversized.name}" (${formatBytes(oversized.size)}) vượt quá dung lượng tối đa (${MAX_FILE_SIZE_MB}MB)`
      );
      return;
    }
    setUploadFiles(combined.slice(0, MAX_FILES_PER_BATCH));
  }

  function handleRemoveFile(index: number) {
    setUploadFiles((prev) => prev.filter((_, idx) => idx !== index));
  }

  function validate(): string | null {
    setTriedSave(true);
    const error = Object.entries(formErrors)[0];
    if (error) {
      const field = document.getElementById(`${dateId}-${error[0]}`);
      field?.scrollIntoView({ block: "center" });
      (field?.querySelector<HTMLElement>("input:not([type=hidden]), select, button") ?? field)?.focus({ preventScroll: true });
      return error[1];
    }
    if (
      !isAddendum &&
      contractType === "DINH_KY" &&
      feeValue &&
      (!billingCycle || (!serviceStartAt && !effectiveAt))
    )
      return "Chọn chu kỳ và tháng bắt đầu dịch vụ khi cấu hình phí mỗi kỳ.";
    return null;
  }

  async function save(thenGenerate: boolean) {
    if (pending || locked) return;
    if (noteOnly) {
      if (!id || !hasNoteChanges) return;
      const submittedNote = note;
      startTransition(async () => {
        const res = await updateContractNoteAction({ id, note: submittedNote, expectedNote: savedNote });
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        const normalizedNote = res.data?.note ?? null;
        setSavedNote(normalizedNote);
        setNote((current) => current === submittedNote ? normalizedNote ?? "" : current);
        toast.success("Đã lưu ghi chú");
        router.refresh();
      });
      return;
    }
    const err = validate();
    if (err) return toast.error(err);

    const submittedSnapshot = formSnapshot;
    const submittedData = buildFormData();
    startTransition(async () => {
      const res = await saveContractAction(submittedData);
      if (!res.ok) {
        toast.error(Object.values(res.fieldErrors ?? {})[0] ?? res.error);
        return;
      }
      if (!res.data?.id || !res.data.updatedAt) {
        toast.error("Chưa xác nhận được dữ liệu hợp đồng đã lưu. Vui lòng tải lại hồ sơ.");
        router.refresh();
        return;
      }
      const newId = res.data.id;
      setSavedSnapshot(submittedSnapshot);
      setSavedRevision(res.data.updatedAt);
      if (uploadFiles.length > 0) {
        const fdFile = new FormData();
        uploadFiles.forEach((f) => fdFile.append("files", f));
        const up = await uploadContractFilesAction(newId, fdFile);
        if (!up.ok) {
          toast.error(up.error || "Lỗi tải lên tài liệu ký tay");
          router.push(`/contracts/${newId}`);
          router.refresh();
          return;
        }
        setUploadFiles([]);
      }

      if (!thenGenerate && (!canExport || !items.some((item) => item.name.trim()))) {
        toast.success(
          uploadFiles.length > 0
            ? `Đã lưu hợp đồng + ${uploadFiles.length} tài liệu đính kèm`
            : "Đã lưu hợp đồng"
        );
        router.push(`/contracts/${newId}`);
        router.refresh();
        return;
      }
      const gen = await generateDocAction(newId);
      if (!gen.ok) {
        toast.error("Đã lưu hợp đồng. Không tạo được văn bản xem trước: " + gen.error);
        router.push(`/contracts/${newId}`);
        router.refresh();
        return;
      }
      toast.success(thenGenerate ? "Đã lưu và tạo tài liệu Word" : "Đã lưu hợp đồng và tạo bản xem trước");
      if (thenGenerate) window.open(`/api/contract/${newId}/doc?att=${gen.data?.attachmentId}&download=1`, "_blank");
      router.push(`/contracts/${newId}`);
      router.refresh();
    });
  }

  return (

    <div className="space-y-5">
      {/* Lock Banner */}
      {(locked || noteOnly) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-950/20 dark:border-amber-900/50 shadow-xs">
          <span className="flex items-center gap-2">
            <Lock className="h-4 w-4" /> {noteOnly ? "Hợp đồng đang hiệu lực — thông tin tài chính đã khóa." : "Hợp đồng đang khóa chỉnh sửa."}
          </span>
        </div>
      )}

      {/* CARD 1: CHỦ THỂ HỢP ĐỒNG (BÊN A & BÊN B) */}
      <section className="space-y-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 sm:p-5 shadow-xs">
        <fieldset disabled={disabled || !!id} className="flex flex-wrap gap-4 border-b border-zinc-100 pb-3 dark:border-zinc-800">
          <legend className="mb-2 text-xs font-semibold text-zinc-600 dark:text-zinc-400">Loại văn bản<RequiredMark /></legend>
          {[{ value: "HOP_DONG", label: "Hợp đồng chính" }, { value: "PHU_LUC", label: "Phụ lục hợp đồng" }].map((type) => <label key={type.value} className="flex cursor-pointer items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
            <input type="radio" name="contract-document-type" value={type.value} checked={docType === type.value} className="accent-brand-600" onChange={() => { ++baseRequest.current; setDocType(type.value); setParentContractId(""); setRefContractNo(""); setRefContractDate(""); }} />{type.label}
          </label>)}
        </fieldset>
        <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
          <div className="flex items-center gap-2">
            <div className="h-2.5 w-2.5 rounded-full bg-brand-500 ring-2 ring-brand-100 dark:ring-brand-950" />
            <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
              1. Chủ thể ký kết hợp đồng
            </h3>
          </div>
          {cust && !disabled && (
            <button
              type="button"
              onClick={handleSyncFromCustomer}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg text-brand-700 bg-brand-50 hover:bg-brand-100 dark:text-brand-300 dark:bg-brand-950/60 dark:hover:bg-brand-900/60 border border-brand-200 dark:border-brand-800 transition-colors cursor-pointer shadow-2xs"
              title="Đồng bộ lại thông tin Người đại diện và chức vụ từ Hồ sơ Khách hàng"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Đồng bộ từ Khách hàng</span>
            </button>
          )}
        </div>

        {/* Bên A: Khách hàng */}
        <div className="space-y-3">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
              Bên A — Khách hàng<RequiredMark />
            </label>
            <fieldset id={`${dateId}-customerId`} disabled={!!id || disabled} aria-label="Bên A — Khách hàng" aria-describedby={describedBy("customerId")}>
            <ComboSelect
              name="_customer"
              options={customers.map((c) => ({
                id: c.id,
                label: `${c.name}`,
              }))}
              defaultValue={customerId}
              searchPlaceholder="Tìm kiếm khách hàng theo tên, mã hồ sơ, MST…"
              onChange={onPickCustomer}
              />
            </fieldset>
            <ContractFieldError id={`${dateId}-customerId-error`} message={visibleErrors.customerId} />
            {isPriceAddendum && parentContractId && !disabled && (
              <button type="button" disabled={disabled} className="text-xs text-brand-700 underline" onClick={() => void selectParent(parentContractId)}>
                Nạp lại bảng giá theo ngày hiệu lực
              </button>
            )}
          </div>

          {/* Quick info card for selected customer */}
          {cust && (
            <div className="grid grid-cols-3 gap-2 rounded-lg border border-zinc-100 dark:border-zinc-900 bg-zinc-50/70 dark:bg-zinc-900/30 p-2.5 text-[11px]">
              <div>
                <span className="text-zinc-400 block">Loại hồ sơ:</span>
                <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                  {cust.customerType === "HO_KINH_DOANH" ? "Hộ Kinh Doanh" : "Doanh nghiệp"}
                </span>
              </div>
              <div className="truncate">
                <span className="text-zinc-400 block">Tên pháp nhân:</span>
                <span className="font-semibold text-zinc-800 dark:text-zinc-200 truncate block" title={cust.name}>
                  {cust.name}
                </span>
              </div>
              <div>
                <span className="text-zinc-400 block">Mã số thuế:</span>
                <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                  {cust.taxCode || "—"}
                </span>
              </div>
            </div>
          )}

          {/* Representatives */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="mb-1 block text-xs text-zinc-500">Danh xưng</label>
              <select
                value={customerRepGender}
                onChange={(e) => setCustomerRepGender(e.target.value)}
                className={inputCls}
                disabled={disabled || isAddendum}
              >
                <option>Ông</option>
                <option>Bà</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={`${dateId}-customerRep`} className="mb-1 block text-xs text-zinc-500">
                {cust?.customerType === "HO_KINH_DOANH" ? "Chủ hộ kinh doanh" : "Người đại diện pháp luật"}{!isAddendum && <RequiredMark />}
              </label>
              <input
                id={`${dateId}-customerRep`}
                value={customerRep}
                onChange={(e) => setCustomerRep(e.target.value)}
                placeholder={
                  cust?.legalRepName ??
                  (cust?.customerType === "HO_KINH_DOANH" ? "Họ tên chủ hộ" : "Họ tên người đại diện")
                }
                required={!isAddendum}
                aria-invalid={Boolean(visibleErrors.customerRep) || undefined}
                aria-describedby={describedBy("customerRep")}
                className={cn(inputCls, visibleErrors.customerRep && "border-red-500")}
                disabled={disabled || isAddendum}
              />
              <ContractFieldError id={`${dateId}-customerRep-error`} message={visibleErrors.customerRep} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-500">
                Chức vụ người đại diện
              </label>
              <input
                value={customerRepTitle}
                onChange={(e) => setCustomerRepTitle(e.target.value)}
                placeholder={repTitleDefault(cust?.customerType)}
                className={inputCls}
                disabled={disabled || isAddendum}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-zinc-500">Điện thoại liên hệ Bên A</label>
            <input
              value={partyAPhone}
              onChange={(e) => setPartyAPhone(e.target.value)}
              placeholder="Số điện thoại người đại diện hoặc kế toán viên"
              className={inputCls}
              disabled={disabled || isAddendum}
            />
          </div>
        </div>

        {/* Bên B: Đơn vị cung cấp dịch vụ */}
        <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800/80 space-y-1.5">
          <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
            Bên B — Đơn vị cung cấp dịch vụ
          </label>
          <div className="rounded-lg border border-zinc-100 dark:border-zinc-800/80 bg-zinc-50/60 dark:bg-zinc-900/40 p-3 text-xs text-zinc-600 dark:text-zinc-300 flex items-center justify-between">
            <div>
              <span className="font-semibold text-zinc-800 dark:text-zinc-100">
                Tự động điền theo Cấu hình Pháp nhân Công ty
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* CARD 2: THÔNG TIN VĂN BẢN, THỜI HẠN & CẤU HÌNH PHÍ */}
      <section className="space-y-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 sm:p-5 shadow-xs">
        <div className="flex items-center gap-2 border-b border-zinc-100 dark:border-zinc-800 pb-3">
          <div className="h-2.5 w-2.5 rounded-full bg-brand-500 ring-2 ring-brand-100 dark:ring-brand-950" />
          <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
            2. Thông tin hợp đồng &amp; Thời hạn
          </h3>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="col-span-2 sm:col-span-3">
            <label className="mb-1 block text-xs text-zinc-500">
              Số hợp đồng (Tự động sinh: Tên viết tắt - Mã KH - STT HĐ)
            </label>
            <input
              value={contractCode}
              onChange={(e) => {
                codeTouched.current = true;
                setContractCode(e.target.value);
              }}
              placeholder="VD: KLTN-KH001-01"
              className={inputCls}
              disabled={disabled || isAddendum}
            />
          </div>

          <div>
            <label htmlFor={`${dateId}-contractType`} className="mb-1 block text-xs text-zinc-500">Loại hợp đồng<RequiredMark /></label>
            <select
              id={`${dateId}-contractType`}
              value={contractType}
              onChange={(e) => { setContractType(e.target.value); if (!id) setItems([]); }}
              className={inputCls}
              disabled={disabled || isAddendum}
            >
              <option value="DINH_KY">Định kỳ</option>
              <option value="VU_VIEC">Vụ việc (Một lần)</option>
            </select>
          </div>
          <div>
            <label htmlFor={`${dateId}-signedAt`} className="mb-1 block text-xs text-zinc-500">Ngày ký<RequiredMark /></label>
            <DateField {...dateErrorProps("signedAt")} value={signedAt} onChange={setSignedAt} disabled={disabled} required />
            <ContractFieldError id={`${dateId}-signedAt-error`} message={visibleErrors.signedAt} />
          </div>
          <div>
            <label htmlFor={`${dateId}-effectiveAt`} className="mb-1 block text-xs text-zinc-500">Ngày hiệu lực<RequiredMark /></label>
            <DateField {...dateErrorProps("effectiveAt")} value={effectiveAt} onChange={(value) => {
              setEffectiveAt(value);
              if (!id && !isAddendum && contractType === "DINH_KY" && value) {
                const end = addContractMonths(new Date(value + "T00:00:00Z"), 12).toISOString().slice(0, 10);
                const previousEnd = effectiveAt ? addContractMonths(new Date(effectiveAt + "T00:00:00Z"), 12).toISOString().slice(0, 10) : "";
                if (!expireAt || expireAt === previousEnd) setExpireAt(end);
                if (!serviceEndAt || serviceEndAt === previousEnd) setServiceEndAt(end);
              }
            }} disabled={disabled} required />
            <ContractFieldError id={`${dateId}-effectiveAt-error`} message={visibleErrors.effectiveAt} />
          </div>
            <div>
              <label htmlFor={`${dateId}-expireAt`} className="mb-1 block text-xs text-zinc-500">Ngày hết hiệu lực hợp đồng{!isAddendum && <RequiredMark />}</label>
              <DateField {...dateErrorProps("expireAt")} value={expireAt} onChange={setExpireAt} disabled={disabled || isAddendum} required={!isAddendum} />
              <ContractFieldError id={`${dateId}-expireAt-error`} message={visibleErrors.expireAt} />
            </div>
          {!isAddendum && contractType === "DINH_KY" && (
          <div>
            <label htmlFor={`${dateId}-serviceStartAt`} className="mb-1 block text-xs text-zinc-500">Kỳ bắt đầu phục vụ<RequiredMark /></label>
            <MonthField
              {...dateErrorProps("serviceStartAt")}
              value={serviceStartAt ? serviceStartAt.slice(0, 7) : ""}
              onChange={(val) => setServiceStartAt(val ? `${val}-01` : "")}
              className="w-full"
              disabled={disabled}
              required
            />
            <ContractFieldError id={`${dateId}-serviceStartAt-error`} message={visibleErrors.serviceStartAt} />
          </div>
          )}
          <div>
            <label htmlFor={`${dateId}-serviceEndAt`} className="mb-1 block text-xs text-zinc-500">{isAddendum ? "Ngày kết thúc phụ lục (trống: theo hợp đồng gốc)" : "Hạn hoàn thành dịch vụ"}{!isAddendum && <RequiredMark />}</label>
            <DateField {...dateErrorProps("serviceEndAt")} value={serviceEndAt} onChange={setServiceEndAt} disabled={disabled} required={!isAddendum} />
            <ContractFieldError id={`${dateId}-serviceEndAt-error`} message={visibleErrors.serviceEndAt} />
            {completionWarning && <p id={`${dateId}-completion-warning`} role="status" className="mt-1 text-xs text-amber-700">{completionWarning}</p>}
          </div>
        </div>

              <div className="sm:col-span-2">
                <label htmlFor="contract-payment-terms" className="mb-1 block text-xs text-zinc-500">
                  Điều khoản thanh toán
                </label>
                <input
                  id="contract-payment-terms"
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  maxLength={2000}
                  placeholder="VD: Thanh toán trong vòng 5 ngày đầu kỳ..."
                  className={inputCls}
                  disabled={disabled}
                />
              </div>
        {/* Khối riêng dành cho Phụ lục */}
        {isAddendum && (
          <div className="rounded-lg border border-purple-100 dark:border-purple-900/40 bg-purple-50/20 dark:bg-purple-950/10 p-3.5 space-y-3">
            <span className="text-xs font-bold uppercase tracking-wider text-purple-800 dark:text-purple-300 block">
              Thông tin phụ lục điều chỉnh
            </span>
            {!id && <div>
              <label htmlFor={`${dateId}-parentContractId`} className="mb-1 block text-xs text-zinc-500">Hợp đồng gốc đang hiệu lực<RequiredMark /></label>
              <select id={`${dateId}-parentContractId`} value={parentContractId} onChange={(event) => void selectParent(event.target.value)} disabled={disabled || !customerId} required
                aria-invalid={Boolean(visibleErrors.parentContractId) || undefined} aria-describedby={describedBy("parentContractId")} className={inputCls}>
                <option value="">Chọn hợp đồng gốc</option>
                {parentContractId && !parentChoices.some((p) => p.id === parentContractId) && <option value={parentContractId}>{refContractNo || parentContractId}</option>}
                {parentChoices.map((parent) => <option key={parent.id} value={parent.id}>{parent.contractCode || "Chưa có số hợp đồng"}</option>)}
              </select>
              <ContractFieldError id={`${dateId}-parentContractId-error`} message={visibleErrors.parentContractId} />
              {customerId && !parentChoices.length && !parentContractId && <p className="mt-1 text-xs text-zinc-500">Khách hàng cần có hợp đồng chính đang hiệu lực để lập phụ lục.</p>}
            </div>}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-zinc-500">Số hợp đồng gốc</label>
                <input
                  value={refContractNo}
                  readOnly
                  placeholder="VD: KLTN-KH001-01"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-500">Ngày ký HĐ gốc</label>
                <DateField value={refContractDate} onChange={setRefContractDate} disabled />
              </div>
            </div>


              <div className="sm:col-span-2">
                <label htmlFor={`${dateId}-addendumContent`} className="mb-1 block text-xs text-zinc-500">
                  Nội dung điều chỉnh<RequiredMark />
                </label>
                <textarea
                  id={`${dateId}-addendumContent`}
                  value={addendumContent}
                  onChange={(e) => setAddendumContent(e.target.value)}
                  disabled={disabled}
                  required
                  aria-invalid={Boolean(visibleErrors.addendumContent) || undefined}
                  aria-describedby={describedBy("addendumContent")}
                  rows={3}
                  className={cn(inputCls, visibleErrors.addendumContent && "border-red-500 focus:border-red-500")}
                  placeholder="Mô tả cụ thể nội dung điều chỉnh điều khoản hợp đồng..."
                />
                <ContractFieldError id={`${dateId}-addendumContent-error`} message={visibleErrors.addendumContent} />
              </div>


            <fieldset disabled={disabled} className="space-y-2">
              <legend className="mb-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300">Mục đích phụ lục</legend>
              {[
                { value: false, title: "Điều chỉnh đơn giá", description: "Khai báo toàn bộ bảng dịch vụ và phí cơ bản mới. Thay thế bảng phí cơ bản từ ngày hiệu lực; các dịch vụ bổ sung vẫn cộng riêng." },
                { value: true, title: "Ký thêm dịch vụ", description: "Chỉ nhập dịch vụ bổ sung. Phí phần này được cộng thêm vào phí cơ bản, không thay thế hợp đồng gốc." },
              ].map((purpose) => <label key={String(purpose.value)} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-xs ${accumulateToParent === purpose.value ? "border-brand-300 bg-brand-50 dark:border-brand-700 dark:bg-brand-950" : "border-zinc-200 dark:border-zinc-800"}`}>
                <input type="radio" name="addendum-purpose" value={purpose.value ? "ADD_SERVICE" : "REPLACE_PRICE"} checked={accumulateToParent === purpose.value} onChange={() => {
                  ++baseRequest.current;
                  setAccumulateToParent(purpose.value);
                  if (purpose.value) { setItems([]); setRecurringNetFee(null); }
                  else if (parentContractId) void selectParent(parentContractId, true);
                }} className="mt-0.5 accent-brand-600" />
                <span><span className="block font-semibold text-zinc-900 dark:text-zinc-100">{purpose.title}</span><span className="mt-1 block leading-relaxed text-zinc-500">{purpose.description}</span></span>
              </label>)}
            </fieldset>
          </div>
        )}
      </section>

      {/* CARD 3: DANH MỤC DỊCH VỤ & ĐƠN GIÁ */}
      <section className="space-y-4 rounded-lg bg-white p-4 sm:p-5">
        {serviceSuggestions?.customerId === customerId && serviceSuggestions.type === contractType && !isAddendum && (
          <div className="space-y-1 text-sm">
            {serviceSuggestions.rows.map((row) => {
              const selected = items.some((item) => item.serviceCatalogId === row.serviceCatalogId && (item.applicablePeriod ?? null) === row.applicablePeriod);
              return <label key={row.serviceCatalogId + (row.applicablePeriod ?? "")} className="flex items-center gap-2">
                <input type="checkbox" checked={selected} disabled={disabled || row.reserved} onChange={(event) => {
                  setItems((previous) => event.target.checked ? [...previous.filter((item) => item.name.trim()), row]
                    : previous.filter((item) => item.serviceCatalogId !== row.serviceCatalogId || (item.applicablePeriod ?? null) !== row.applicablePeriod));
                }} />
                {row.name}{row.applicablePeriod && ` · Niên độ ${row.applicablePeriod}`}
                {row.reserved && ` · Đã có hợp đồng ${row.contractCode ?? ""}`}
              </label>;
            })}
          </div>
        )}
        <h3 id={`${dateId}-items`} tabIndex={-1} className="text-base font-semibold text-zinc-900">
          3. Danh mục dịch vụ &amp; đơn giá
          {!isAddendum && <RequiredMark />}
        </h3>
        <ContractFieldError id={`${dateId}-items-error`} message={visibleErrors.items} />

        {/* 3.3. Interactive Items Data Grid */}
        <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          <table aria-label="Chi tiết dịch vụ hợp đồng" aria-describedby={describedBy("items")} className="w-full min-w-[760px] table-fixed text-sm">
            <colgroup>
              <col />
              {isPriceAddendum ? <><col className="w-32" /><col className="w-20" /><col className="w-32" /><col className="w-20" /></>
                : <><col className="w-20" /><col className="w-24" /><col className="w-40" /><col className="w-36" /></>}
              {!disabled && <col className="w-10" />}
            </colgroup>
            <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-xs font-medium text-zinc-500">
              <tr>
                <th scope="col" className="px-3 py-3">Dịch vụ<RequiredMark /></th>
                {isPriceAddendum ? <>
                  <th scope="col" className="px-3 py-3 text-right">Đơn giá cũ</th>
                  <th scope="col" className="px-3 py-3">VAT cũ</th>
                  <th scope="col" className="px-3 py-3 text-right">Đơn giá mới<RequiredMark /></th>
                  <th scope="col" className="px-3 py-3">VAT mới</th>
                </> : <>
                  <th scope="col" className="px-2 py-3">ĐVT</th>
                  <th scope="col" className="px-2 py-3 text-right">Thời gian</th>
                  <th scope="col" className="px-3 py-3 text-right">Đơn giá chưa thuế<RequiredMark /></th>
                  <th scope="col" className="px-3 py-3 text-right">Thành tiền</th>
                </>}
                {!disabled && <th scope="col"><span className="sr-only">Thao tác</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {items.map((it, i) => (
                <tr
                  key={i}
                  className="align-top"
                >
                  <td className="p-3">
                    <div className="flex min-w-0 items-center">
                      <ServiceLineInput value={it.name} catalog={availableCatalog}
                        disabled={disabled} focusRequested={focusLine === i} rowNumber={i + 1} className={lineInputCls}
                        onChange={(value) => updateItem(i, { name: value })}
                        onSelect={(service) => handleSelectCatalogItem(service, i)}
                        onUseText={() => updateItem(i, {
                          name: it.name.trim(), serviceCatalogId: null, applicablePeriod: undefined,
                          ...(isPriceAddendum ? { oldUnitPrice: "" } : {}),
                        })} />
                    </div>
                    {(it.applicablePeriod || annualCatalogIds.has(it.serviceCatalogId ?? "")) && (
                      <label className="flex items-center text-xs text-zinc-500">Niên độ{annualCatalogIds.has(it.serviceCatalogId ?? "") && <RequiredMark />}
                        <input aria-label="Niên độ tài chính" inputMode="numeric" maxLength={4} disabled={disabled} required={annualCatalogIds.has(it.serviceCatalogId ?? "")}
                          className="ml-2 w-20 rounded border border-zinc-200 px-2 py-1 text-xs focus:border-brand-500 focus:outline-none"
                          value={it.applicablePeriod ?? ""} onChange={(event) => updateItem(i, { applicablePeriod: event.target.value })} />
                      </label>
                    )}
                  </td>

                  {/* Cột theo loại (Phụ lục giá vs Tiêu chuẩn) */}
                  {isPriceAddendum ? (
                    <>
                      <td className="p-3">
                        <MoneyInput
                          value={it.oldUnitPrice ?? ""}
                          onChange={(v) => updateItem(i, { oldUnitPrice: v })}
                          className={lineInputCls + " text-right tabular-nums"}
                          disabled={disabled}
                        />
                      </td>
                      <td className="p-3">
                        <select
                          value={it.oldVatPercent ?? 8}
                          onChange={(e) =>
                            updateItem(i, { oldVatPercent: Number(e.target.value) })
                          }
                          className={lineInputCls}
                          disabled={disabled}
                        >
                          <option value="0">0%</option>
                          <option value="8">8%</option>
                          <option value="10">10%</option>
                        </select>
                      </td>
                      <td className="p-3">
                        <MoneyInput
                          value={it.unitPrice}
                          onChange={(v) => updateItem(i, { unitPrice: v })}
                          className={lineInputCls + " text-right tabular-nums"}
                          disabled={disabled}
                          required
                        />
                        <span className="text-[10px] text-zinc-500">
                          {!it.oldUnitPrice ? "Dịch vụ mới" : it.oldUnitPrice === it.unitPrice && it.oldVatPercent === it.newVatPercent ? "Giữ nguyên" : "Điều chỉnh"}
                        </span>
                      </td>
                      <td className="p-3">
                        <select
                          value={it.newVatPercent ?? 8}
                          onChange={(e) =>
                            updateItem(i, { newVatPercent: Number(e.target.value) })
                          }
                          className={lineInputCls}
                          disabled={disabled}
                        >
                          <option value="0">0%</option>
                          <option value="8">8%</option>
                          <option value="10">10%</option>
                        </select>
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="p-3">
                        <input
                          value={it.unit}
                          onChange={(e) => updateItem(i, { unit: e.target.value })}
                          placeholder="Tháng"
                          className={lineInputCls}
                          disabled={disabled}
                        />
                      </td>
                      <td className="p-3">
                        <input
                          value={it.period}
                          onChange={(e) => updateItem(i, { period: e.target.value })}
                          placeholder="1"
                          className={lineInputCls + " text-right tabular-nums"}
                          disabled={disabled}
                        />
                      </td>
                      <td className="p-3">
                        <MoneyInput
                          value={it.unitPrice}
                          onChange={(v) => updateItem(i, { unitPrice: v })}
                          className={lineInputCls + " text-right tabular-nums"}
                          disabled={disabled}
                          required
                        />
                      </td>
                      <td className="px-3 py-5 text-right tabular-nums">
                        {groupDot(totals.amounts[i] ?? 0n)} ₫
                      </td>
                    </>
                  )}

                  {/* Nút xóa dòng */}
                  {!disabled && (
                    <td className="px-2 py-5 text-center">
                      <button
                        type="button"
                        onClick={() => removeItem(i)}
                        title="Xóa dòng dịch vụ này"
                        className="p-1 rounded-md text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {!disabled && <tr>
                <td colSpan={6} className="px-3 py-3">
                  <button type="button" onClick={handleAddLine}
                    className="inline-flex items-center gap-1.5 rounded text-sm font-medium text-brand-600 hover:text-brand-700 focus-visible:outline-brand-500">
                    <Plus className="h-4 w-4" aria-hidden="true" /> Thêm một dòng
                  </button>
                </td>
              </tr>}
              {disabled && items.length === 0 && <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-sm text-zinc-500">Chưa có dịch vụ.</td>
              </tr>}
            </tbody>
          </table>
        </div>

        <div className="ml-auto w-full max-w-xs space-y-2 pt-3 text-sm tabular-nums text-zinc-900">
          <div className="flex justify-between gap-4">
            <span>Tiền trước thuế</span>
            <span>{groupDot(totals.net)} ₫</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <label className="inline-flex items-center gap-1">
              Chiết khấu (
              <input type="number" min={0} max={100} step="any" value={discountPercent}
                aria-label="Chiết khấu phần trăm" disabled={disabled}
                onChange={(event) => setDiscountPercent(Math.max(0, Math.min(100, Number(event.target.value) || 0)))}
                className="w-14 rounded border border-transparent bg-transparent text-center text-sm hover:border-zinc-200 focus:border-brand-500 focus:outline-none disabled:opacity-100" />
              %)
            </label>
            <span>-{groupDot(totals.discount)} ₫</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <label className="inline-flex items-center">
              VAT (
              <select value={vatPercent} onChange={(event) => setVatPercent(Number(event.target.value))}
                aria-label="Thuế suất VAT" disabled={disabled}
                className="rounded border border-transparent bg-transparent py-0.5 text-sm hover:border-zinc-200 focus:border-brand-500 focus:outline-none disabled:appearance-none disabled:opacity-100">
                {VAT_OPTIONS.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
              %)
            </label>
            <span>{groupDot(totals.vat)} ₫</span>
          </div>
          <div className="flex justify-between gap-4 border-t pt-2 font-bold">
            <span>Tổng thanh toán</span>
            <span>{groupDot(totals.gross)} ₫</span>
          </div>
          <p className="pt-1 text-xs italic text-zinc-400">Bằng chữ: {totals.words}</p>
        </div>
      </section>

      {/* CARD 4: GHI CHÚ ĐIỀU KHOẢN */}
      <section className="space-y-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 sm:p-5 shadow-xs">
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Ghi chú điều khoản hợp đồng
          </label>
          <textarea
            aria-label="Ghi chú điều khoản hợp đồng"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            className={inputCls}
            placeholder="Ghi chú nội bộ..."
            disabled={locked}
          />
        </div>

        {/* Upload file đính kèm chỉ khi tạo mới chưa có ID */}
        {!id && (
          <div className="space-y-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Tài liệu ký tay kèm theo (tùy chọn)
              </label>
              {uploadFiles.length > 0 && (
                <span className="text-[11px] font-medium text-brand-600 dark:text-brand-400">
                  Đã chọn {uploadFiles.length}/{MAX_FILES_PER_BATCH} tệp
                </span>
              )}
            </div>

            {uploadFiles.length > 0 && (
              <div className="space-y-1.5">
                {uploadFiles.map((file, idx) => (
                  <div
                    key={`${file.name}-${idx}`}
                    className="flex items-center gap-2 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/20 px-3 py-1.5 text-xs"
                  >
                    <FileText className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="flex-1 truncate font-medium text-emerald-800 dark:text-emerald-300">
                      {file.name}
                    </span>
                    <span className="text-[10px] text-zinc-400 font-mono">
                      {formatBytes(file.size)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveFile(idx)}
                      className="text-zinc-400 hover:text-red-600 transition-colors p-1"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {uploadFiles.length < MAX_FILES_PER_BATCH && (
              <label
                className={`flex cursor-pointer items-center gap-2.5 rounded-lg border-2 border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 px-4 py-3 text-xs text-zinc-500 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors ${
                  disabled ? "pointer-events-none opacity-60" : ""
                }`}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const dropped = Array.from(e.dataTransfer.files ?? []);
                  if (dropped.length > 0) handleAddFiles(dropped);
                }}
              >
                <UploadCloud className="h-4 w-4 text-brand-500 shrink-0" />
                <span>
                  Kéo thả file scan HĐ đã ký (.pdf, .doc, .docx, .png, .jpg — tối đa{" "}
                  {MAX_FILES_PER_BATCH} file)
                </span>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
                  className="hidden"
                  disabled={disabled}
                  onChange={(e) => {
                    const selected = Array.from(e.target.files ?? []);
                    if (selected.length > 0) handleAddFiles(selected);
                  }}
                />
              </label>
            )}
          </div>
        )}

        {/* Nút hành động */}
        {(!noteOnly || (!locked && (hasNoteChanges || pending))) && <ContractFormActions targetId={actionsTargetId}>
          <div className={`flex flex-wrap gap-2 ${actionsTargetId ? "" : "pt-2"}`}>
            <button
              type="button"
              onClick={() => save(false)}
              disabled={pending || locked}
              className="rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300 transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer"
            >
              <Save className="h-4 w-4" />{" "}
              {noteOnly
                ? "Lưu ghi chú"
                : uploadFiles.length > 0
                ? `Lưu & tải ${uploadFiles.length} tài liệu`
                : id
                ? "Lưu thay đổi"
                : "Lưu nháp"}
            </button>
          </div>
        </ContractFormActions>}
      </section>
    </div>
  );
}
