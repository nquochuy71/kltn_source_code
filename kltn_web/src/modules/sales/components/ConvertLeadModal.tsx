"use client";

import { confirmServiceWarning } from "../lib/confirm-service-warning";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  X,
  Sparkles,
  Building2,
  Store,
  ArrowRight,
  ArrowLeft,
  Loader2,
  Link2,
  Plus,
  UserCheck,
  Calendar,
  Layers,
  Users,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
} from "lucide-react";
import { CustomerType } from "@prisma/client";
import { SerializedLead } from "./LeadCard";
import { convertWonLeadToCustomerAndContractAction, getLeadConversionQuoteAction, findMatchingCustomersAction, checkTaxCodeDuplicateAction } from "../actions";
import { toast } from "sonner";
import type { ConversionQuote } from "../lib/conversion-quote";
import { ConversionQuoteSummary } from "./ConversionQuoteSummary";
import { useConfirm } from "@/components/common/ConfirmProvider";
import {
  type AssigneeUser,
  getSuggestedManagers,
  getSuggestedAssignees,
  findManagerForAssignee,
  isSubordinateOf,
  formatAssigneeLabel,
} from "../lib/hierarchy-helper";

interface ConvertLeadModalProps {
  isOpen: boolean;
  lead: SerializedLead;
  assignees: AssigneeUser[];
  onClose: () => void;
  onSuccess: () => void;
}

type MatchingCustomer = {
  id: string;
  name: string;
  fileCode: string | null;
  legalRepName?: string | null;
  legalRepTitle?: string | null;
  taxCode: string | null;
  identityCard: string | null;
  managerId: string | null;
  assigneeId: string | null;
};

function defaultLegalRepTitle(customerType: CustomerType) {
  if (customerType === CustomerType.HO_KINH_DOANH) return "Chủ hộ";
  return "Giám đốc";
}

export function ConvertLeadModal({
  isOpen,
  lead,
  assignees,
  onClose,
  onSuccess
}: ConvertLeadModalProps) {
  const confirm = useConfirm();
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingTax, setIsCheckingTax] = useState(false);
  const [duplicateCustomer, setDuplicateCustomer] = useState<{ id: string; name: string; fileCode: string | null } | null>(null);
  const [showDuplicateWarning, setShowDuplicateWarning] = useState(false);


  // --- STEP 1: Link Customer ---
  const [matchingCustomers, setMatchingCustomers] = useState<MatchingCustomer[]>([]);
  const [loadingMatches, setLoadingMatches] = useState(false);
  const [linkedCustomerId, setLinkedCustomerId] = useState<string | null>(lead.linkedCustomerId || null);
  const [linkMode, setLinkMode] = useState<"NEW" | "EXISTING">(lead.linkedCustomerId ? "EXISTING" : "NEW");

  // --- STEP 2: Tax Info ---
  const [customerType, setCustomerType] = useState<CustomerType>(
    (lead.customerType as CustomerType) || CustomerType.DOANH_NGHIEP
  );

  const [name, setName] = useState(() => lead.companyName || lead.contactName || lead.title);
  const [taxCode, setTaxCode] = useState(() => lead.taxCode || lead.identityCard || "");
  const [representativeSource, setRepresentativeSource] = useState<string | null>(null);
  const [legalRepName, setLegalRepName] = useState(() => lead.legalRepName || "");
  const [legalRepTitle, setLegalRepTitle] = useState(() => lead.legalRepTitle || defaultLegalRepTitle(
    (lead.customerType as CustomerType) || CustomerType.DOANH_NGHIEP
  ));

  // --- STEP 3: Scoping & Assignment ---
  const [serviceStartAt] = useState(() => {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, "0");
    const dd = String(today.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`; // Default to today's date
  });

  const [managerId, setManagerId] = useState<string>("");
  const [assigneeId, setAssigneeId] = useState<string>("");
  const [handoverNote, setHandoverNote] = useState<string>("");

  // --- Memoized Hierarchy & Suggestions ---
  const selectedManager = useMemo(
    () => assignees.find((a) => a.id === managerId) || null,
    [assignees, managerId]
  );
  const selectedAssignee = useMemo(
    () => assignees.find((a) => a.id === assigneeId) || null,
    [assignees, assigneeId]
  );
  const { primary: primaryManagers, others: otherManagers } = useMemo(
    () => getSuggestedManagers(assignees),
    [assignees]
  );

  const { subordinates: suggestedSubordinates, others: otherAssignees } = useMemo(
    () => getSuggestedAssignees(managerId, assignees),
    [managerId, assignees]
  );

  const isAssigneeUnderManager = useMemo(() => {
    if (!managerId || !assigneeId) return false;
    return isSubordinateOf(assigneeId, managerId, assignees);
  }, [managerId, assigneeId, assignees]);

  const suggestedManagerForAssignee = useMemo(() => {
    if (!assigneeId) return null;
    return findManagerForAssignee(assigneeId, assignees);
  }, [assigneeId, assignees]);

  // Handler khi chọn Kế toán trưởng (Manager)
  const handleManagerChange = (newManagerId: string) => {
    setManagerId(newManagerId);


  };

  // Handler khi chọn Kế toán viên (Assignee)
  const handleAssigneeChange = (newAssigneeId: string) => {
    setAssigneeId(newAssigneeId);

    // Nếu Kế toán trưởng chưa được chọn mà người dùng chọn Kế toán viên trước
    // -> Tự động suy luận Kế toán trưởng từ chuỗi quản lý theo sơ đồ tổ chức
    if (!managerId && newAssigneeId) {
      const suggested = findManagerForAssignee(newAssigneeId, assignees);
      if (suggested) {
        setManagerId(suggested.id);

        const assigneeUser = assignees.find((a) => a.id === newAssigneeId);
        toast.info(
          `Đã tự động gợi ý Kế toán trưởng: ${suggested.name} theo sơ đồ tổ chức của ${assigneeUser?.name || "nhân sự"}`
        );
      }
    }
  };

  const [quoteReloadKey, setQuoteReloadKey] = useState(0);
  const [quoteResult, setQuoteResult] = useState<{
    leadId: string;
    reloadKey: number;
    data?: ConversionQuote;
    error?: string;
  } | null>(null);
  const currentQuoteResult = quoteResult?.leadId === lead.id && quoteResult.reloadKey === quoteReloadKey
    ? quoteResult : null;
  const quote = currentQuoteResult?.data;
  const isLoadingQuote = !currentQuoteResult;

  useEffect(() => {
    if (!isOpen || step !== 3) return;
    let cancelled = false;
    async function loadQuote() {
      try {
        const result = await getLeadConversionQuoteAction(lead.id);
        if (cancelled) return;
        setQuoteResult({ leadId: lead.id, reloadKey: quoteReloadKey,
          ...(result.success ? { data: result.data } : { error: result.error }) });
      } catch {
        if (!cancelled) setQuoteResult({ leadId: lead.id, reloadKey: quoteReloadKey,
          error: "Không tải được báo giá mới nhất. Vui lòng thử lại." });
      }
    }
    void loadQuote();
    return () => { cancelled = true; };
  }, [isOpen, lead.id, quoteReloadKey, step]);

  // Đồng bộ lại danh sách dịch vụ active khi lead thay đổi
  const [prevLeadId, setPrevLeadId] = useState<string | null>(lead?.id || null);
  if (lead && lead.id !== prevLeadId) {
    setPrevLeadId(lead.id);
    setCustomerType((lead.customerType as CustomerType) || CustomerType.DOANH_NGHIEP);
    setRepresentativeSource(null);
    setLegalRepName(lead.legalRepName || "");
    setLegalRepTitle(lead.legalRepTitle || defaultLegalRepTitle((lead.customerType as CustomerType) || CustomerType.DOANH_NGHIEP));
  }

  useEffect(() => {
    if (isOpen && lead.id) {
      const fetchMatches = async () => {
        setLoadingMatches(true);
        const res = await findMatchingCustomersAction(lead.id);
        setLoadingMatches(false);
        if (res.success && res.data) {
          setMatchingCustomers(res.data as MatchingCustomer[]);
          if (lead.linkedCustomerId) {
            setLinkedCustomerId(lead.linkedCustomerId);
            setLinkMode("EXISTING");
          } else if (res.data.length > 0) {
            setLinkedCustomerId(res.data[0].id);
            setLinkMode("EXISTING");
          }
        }
      };

      fetchMatches();
    }
  }, [isOpen, lead]);

  if (!isOpen) return null;

  // Handle Type Change in Step 2
  const handleTypeChange = (newType: CustomerType) => {
    setCustomerType(newType);
    setName(lead.companyName || lead.contactName || lead.title);
    setTaxCode(lead.taxCode || lead.identityCard || "");
    setLegalRepTitle(defaultLegalRepTitle(newType));
  };

  // Navigations
  const handleNext = async () => {
    if (step === 1) {
      // If linked mode but no selected customer
      if (linkMode === "EXISTING" && !linkedCustomerId) {
        toast.error("Vui lòng chọn khách hàng để liên kết hoặc chọn 'Tạo khách hàng mới'");
        return;
      }
      if (linkMode === "EXISTING") {
        const customer = matchingCustomers.find((entry) => entry.id === linkedCustomerId);
        const available = (id: string | null | undefined) =>
          assignees.some((user) => user.id === id) ? id ?? "" : "";
        setManagerId(available(customer?.managerId));
        setAssigneeId(available(customer?.assigneeId));
        if ([customer?.managerId, customer?.assigneeId].some((id) => id && !available(id))) {
          toast.warning("Có nhân sự cũ không còn khả dụng. Vui lòng chọn người thay thế cho vị trí bắt buộc.");
        }
      }
      const customer = linkMode === "EXISTING" ? matchingCustomers.find((entry) => entry.id === linkedCustomerId) : undefined;
      const source = linkMode === "EXISTING" ? linkedCustomerId : "";
      if (representativeSource !== source) {
        setRepresentativeSource(source);
        setLegalRepName(lead.legalRepName?.trim() || customer?.legalRepName || "");
        setLegalRepTitle(lead.legalRepTitle?.trim() || customer?.legalRepTitle || defaultLegalRepTitle(customerType));
      }
      setStep(2);
    } else if (step === 2) {
      // Validate step 2 inputs
      if (!name.trim()) {
        toast.error("Tên khách hàng không được để trống");
        return;
      }
      if (!legalRepName.trim() || !legalRepTitle.trim()) {
        toast.error("Vui lòng nhập đầy đủ Họ tên và Chức vụ Người đại diện pháp luật");
        return;
      }
      const cleanTax = taxCode.trim().replace(/[^0-9]/g, "");

      if (customerType === CustomerType.DOANH_NGHIEP) {
        if (!cleanTax) {
          toast.error("Doanh nghiệp bắt buộc phải có Mã số thuế");
          return;
        }
        if (cleanTax.length !== 10 && cleanTax.length !== 13) {
          toast.error("Mã số thuế doanh nghiệp phải gồm 10 hoặc 13 chữ số (hoặc dạng chi nhánh 10 số - 3 số)");
          return;
        }
      } else if (customerType === CustomerType.HO_KINH_DOANH) {
        if (cleanTax && cleanTax.length !== 10 && cleanTax.length !== 12 && cleanTax.length !== 13) {
          toast.error("Mã số thuế / CCCD hộ kinh doanh nếu có phải gồm 10, 12 chữ số (CCCD TT 90/2026) hoặc 13 chữ số");
          return;
        }
      }

      // Check duplicate tax code / CCCD if creating a new customer
      if (linkMode === "NEW") {
        setIsCheckingTax(true);
        try {
          const res = await checkTaxCodeDuplicateAction(cleanTax);
          if (res.success && res.exists && res.customer) {
            setDuplicateCustomer(res.customer);
            setShowDuplicateWarning(true);
            setIsCheckingTax(false);
            return;
          }
        } catch (err) {
          console.error(err);
        } finally {
          setIsCheckingTax(false);
        }
      }
      setQuoteReloadKey((value) => value + 1);
      setStep(3);
    }
  };

  const handlePrev = () => {
    if (step > 1) setStep(step - 1);
  };

  // Submit Final Wizard
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!quote || quote.issue) {
      toast.error(quote?.issue || currentQuoteResult?.error || "Vui lòng chờ tải báo giá mới nhất trước khi xác nhận.");
      return;
    }
    const existingCustomer = linkMode === "EXISTING"
      ? matchingCustomers.find((entry) => entry.id === linkedCustomerId)
      : undefined;
    if ((existingCustomer?.managerId && !managerId) || (existingCustomer?.assigneeId && !assigneeId)) {
      toast.error("Vui lòng chọn người thay thế cho vị trí quản lý hoặc kế toán phụ trách.");
      return;
    }
    if (!serviceStartAt) {
      toast.error("Vui lòng nhập ngày bắt đầu tính phí/phục vụ");
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await confirmServiceWarning((warning) => convertWonLeadToCustomerAndContractAction(
        lead.id,
        customerType,
        name.trim(),
        taxCode.trim() || undefined,
        {
          confirmedServiceWarning: warning,
          linkedCustomerId: linkMode === "EXISTING" ? linkedCustomerId : null,
          serviceStartAt,
          legalRepName: legalRepName.trim(),
          legalRepTitle: legalRepTitle.trim(),
          managerId: managerId || null,
          assigneeId: assigneeId || null,
          handoverNote: handoverNote.trim() || null,
          quoteHash: quote.quoteHash,
        }
      ), (warning) => confirm({
        title: "Kiểm tra dịch vụ trước khi bàn giao",
        description: `${warning}\n\nNếu đã kiểm tra và vẫn tiếp tục, thông tin dịch vụ đang chờ sẽ được cập nhật theo báo giá hiện tại.`,
        confirmLabel: "Xác nhận tiếp tục",
        cancelLabel: "Quay lại kiểm tra",
        variant: "warning",
      }));

      if (res.cancelled) return;
      if (res.success) {
        toast.success(res.message || "Chốt cơ hội và chuyển đổi thành công!");
        onSuccess();
        onClose();
        if (res.contractId) router.push(`/contracts/${res.contractId}`);
      } else {
        toast.error(res.error || "Không thể thực hiện chuyển đổi");
        if ("code" in res && res.code === "QUOTE_CHANGED") setQuoteReloadKey((value) => value + 1);
      }
    } catch (error) {
      console.error(error);
      toast.error("Đã xảy ra lỗi khi kết nối tới máy chủ.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-in fade-in duration-200 overflow-y-auto">
      <div className="relative w-full max-w-2xl max-h-[92vh] my-auto flex flex-col rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl animate-in zoom-in-95 duration-200 overflow-hidden">
        
        {/* Modal Header (Fixed / Non-scrolling) */}
        <div className="shrink-0 p-5 pb-3 border-b border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-950">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div>
                <h2 className="font-bold text-lg text-zinc-900 dark:text-zinc-50">
                  Chốt Cơ hội & Bàn giao Kế toán
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Bước {step}/3: {step === 1 ? "Liên kết khách hàng" : step === 2 ? "Xác minh hồ sơ thuế" : "Phân bổ dịch vụ & nhân sự"}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 hover:text-zinc-650 dark:hover:text-zinc-250 disabled:opacity-50 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Step Progress Bar */}
          <div className="w-full bg-zinc-100 dark:bg-zinc-800 h-1.5 rounded-full overflow-hidden">
            <div
              className="bg-brand-500 h-full transition-all duration-300"
              style={{ width: `${(step / 3) * 100}%` }}
            />
          </div>
        </div>

        {/* WIZARD CONTENT (Scrollable Area) */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 min-h-0 scrollbar-thin">
          
          {/* STEP 1: Link or Create Customer */}
          {step === 1 && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className="flex flex-col gap-2">
                <label className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Phương án tiếp nhận hồ sơ
                </label>
                
                {/* Radio modes */}
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setLinkMode("NEW")}
                    className={`flex items-center gap-2 p-3 rounded-lg border text-left transition-all ${
                      linkMode === "NEW"
                        ? "border-brand-500 bg-brand-50/20 text-brand-700 dark:text-brand-400 ring-2 ring-brand-500/10"
                        : "border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900/50 text-zinc-700 dark:text-zinc-300"
                    }`}
                  >
                    <Plus className="h-4 w-4 shrink-0" />
                    <div>
                      <span className="text-xs font-bold block">Tạo khách hàng mới</span>
                      <span className="text-[10px] text-zinc-400">Thêm hồ sơ crm độc lập</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={matchingCustomers.length === 0}
                    onClick={() => setLinkMode("EXISTING")}
                    className={`flex items-center gap-2 p-3 rounded-lg border text-left transition-all disabled:opacity-50 ${
                      linkMode === "EXISTING"
                        ? "border-brand-500 bg-brand-50/20 text-brand-700 dark:text-brand-400 ring-2 ring-brand-500/10"
                        : "border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900/50 text-zinc-700 dark:text-zinc-300"
                    }`}
                  >
                    <Link2 className="h-4 w-4 shrink-0" />
                    <div>
                      <span className="text-xs font-bold block">Liên kết khách hàng</span>
                      <span className="text-[10px] text-zinc-400">
                        {matchingCustomers.length > 0 ? `Tìm thấy ${matchingCustomers.length} gợi ý` : "Không có gợi ý trùng"}
                      </span>
                    </div>
                  </button>
                </div>
              </div>

              {/* Suggestions selection */}
              {linkMode === "EXISTING" && (
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-zinc-650 dark:text-zinc-350 block">
                    Danh sách Khách hàng gợi ý trùng khớp thông tin:
                  </label>
                  {loadingMatches ? (
                    <div className="flex items-center justify-center p-6 border rounded-lg border-dashed border-zinc-200 dark:border-zinc-800">
                      <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
                    </div>
                  ) : (
                    <div className="max-h-56 overflow-y-auto space-y-2 pr-1 scrollbar-thin">
                      {matchingCustomers.map((cust) => (
                        <div
                          key={cust.id}
                          onClick={() => setLinkedCustomerId(cust.id)}
                          className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer transition-all ${
                            linkedCustomerId === cust.id
                              ? "border-brand-500 bg-brand-50/10 dark:bg-brand-950/10 text-brand-700 dark:text-brand-400 ring-1 ring-brand-500"
                              : "border-zinc-200 dark:border-zinc-800 bg-transparent text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900/40"
                          }`}
                        >
                          <div>
                            <span className="text-xs font-bold block">
                              {cust.name}
                            </span>
                            <span className="text-[10px] text-zinc-500 block mt-0.5">
                              Mã KH: {cust.fileCode || "—"} · MST: {cust.taxCode || cust.identityCard || "—"}
                            </span>
                          </div>
                          {linkedCustomerId === cust.id && (
                            <UserCheck className="h-4 w-4 text-brand-500 shrink-0" />
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-lg bg-zinc-50 dark:bg-zinc-900/50 p-3.5 text-xs text-zinc-500 dark:text-zinc-400 space-y-1">
                <p className="font-bold text-zinc-700 dark:text-zinc-300">Hướng dẫn nghiệp vụ:</p>
                <p>Hệ thống tự động rà soát Mã số thuế, CCCD, số điện thoại và tên để gợi ý khách hàng đã tồn tại. Hãy ưu tiên liên kết thay vì tạo mới để tránh làm sai lệch báo cáo hợp đồng và dữ liệu khách hàng kế toán.</p>
              </div>
            </div>
          )}

          {/* STEP 2: Confirm Tax & Profile */}
          {step === 2 && (
            <div className="space-y-4 animate-in fade-in duration-200">
              {/* Card list for Customer Type */}
              <div>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 mb-1.5">
                  <label className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    Phân loại Khách hàng <span className="text-red-500">*</span>
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {/* DOANH_NGHIEP */}
                  <button
                    type="button"
                    onClick={() => handleTypeChange(CustomerType.DOANH_NGHIEP)}
                    className={`flex flex-col items-center justify-center p-3 rounded-lg border text-center transition-all ${
                      customerType === CustomerType.DOANH_NGHIEP
                        ? "border-brand-500 bg-brand-50/50 dark:bg-brand-950/20 text-brand-700 dark:text-brand-400 ring-2 ring-brand-500/20"
                        : "border-zinc-200 dark:border-zinc-800 bg-transparent text-zinc-650 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900/50"
                    }`}
                  >
                    <Building2 className={`h-5 w-5 mb-1 ${customerType === CustomerType.DOANH_NGHIEP ? "text-brand-500" : "text-zinc-400"}`} />
                    <span className="text-xs font-semibold block">Doanh nghiệp</span>
                  </button>

                  {/* HO_KINH_DOANH */}
                  <button
                    type="button"
                    onClick={() => handleTypeChange(CustomerType.HO_KINH_DOANH)}
                    className={`flex flex-col items-center justify-center p-3 rounded-lg border text-center transition-all ${
                      customerType === CustomerType.HO_KINH_DOANH
                        ? "border-brand-500 bg-brand-50/50 dark:bg-brand-950/20 text-brand-700 dark:text-brand-400 ring-2 ring-brand-500/20"
                        : "border-zinc-200 dark:border-zinc-800 bg-transparent text-zinc-650 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900/50"
                    }`}
                  >
                    <Store className={`h-5 w-5 mb-1 ${customerType === CustomerType.HO_KINH_DOANH ? "text-brand-500" : "text-zinc-400"}`} />
                    <span className="text-xs font-semibold block">Hộ kinh doanh</span>
                  </button>
                </div>
              </div>

              {/* Customer Name */}
              <div>
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                  Tên Khách hàng / Pháp nhân nhận bàn giao <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Tên công ty / Tên hộ kinh doanh..."
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30"
                />
              </div>

              {/* Tax Code / Identity Card */}
              <div>
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                  {customerType === CustomerType.DOANH_NGHIEP
                    ? "Mã số thuế doanh nghiệp *"
                    : "Mã số thuế / Số CCCD chủ hộ"}
                </label>
                <input
                  type="text"
                  required={customerType === CustomerType.DOANH_NGHIEP}
                  value={taxCode}
                  onChange={(e) => setTaxCode(e.target.value)}
                  placeholder={
                    customerType === CustomerType.DOANH_NGHIEP
                      ? "Ví dụ: 0314379237 hoặc 0314379237-001"
                      : "Ví dụ: 0314379237 hoặc 079090001234 (CCCD)"
                  }
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30"
                />
              </div>

              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 p-3 space-y-3">
                <p className="text-xs font-bold text-zinc-700 dark:text-zinc-300">Người đại diện pháp luật (theo GPKD)</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-zinc-700 dark:text-zinc-300">Họ và tên <span className="text-red-500">*</span></span>
                    <input
                      type="text"
                      value={legalRepName}
                      onChange={(e) => setLegalRepName(e.target.value)}
                      placeholder="Họ tên trên giấy đăng ký"
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-zinc-700 dark:text-zinc-300">Chức vụ <span className="text-red-500">*</span></span>
                    <input
                      type="text"
                      value={legalRepTitle}
                      onChange={(e) => setLegalRepTitle(e.target.value)}
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30"
                    />
                  </label>
                </div>
                <p className="text-[11px] text-zinc-400 dark:text-zinc-500">
                  Đối chiếu thông tin với giấy đăng ký trước khi xác nhận.
                </p>
              </div>
            </div>
          )}

          {/* STEP 3: Services Scoping & Team assignment */}
          {step === 3 && (
            <form onSubmit={handleSubmit} className="space-y-4 animate-in fade-in duration-200">
              
              <div>
                {/* Service start date */}
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1 mb-1.5">
                  <Calendar className="h-3.5 w-3.5 text-zinc-400" />
                  <span>Ngày tiếp nhận</span>
                </label>
                <p className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 px-3 py-2 text-sm text-zinc-700 dark:text-zinc-300">
                {new Date(`${serviceStartAt}T00:00:00`).toLocaleDateString("vi-VN")}
                </p>
              </div>

              {/* Saved quote: commercial terms are read-only during handover. */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 flex items-center gap-1">
                    <Layers className="h-3.5 w-3.5 text-zinc-400" />
                    <span>Danh sách dịch vụ</span>
                  </label>
                  <div className="flex items-center gap-3">
                    {quote && <span className="text-xs text-zinc-400">{quote.items.length} dịch vụ</span>}
                    <button type="button" onClick={() => setQuoteReloadKey((value) => value + 1)}
                      disabled={isSubmitting || isLoadingQuote}
                      className="text-xs text-brand-600 hover:underline disabled:opacity-50">
                      Tải lại báo giá
                    </button>
                  </div>
                </div>
                {isLoadingQuote ? <p role="status" className="flex items-center gap-2 py-4 text-sm text-zinc-500">
                  <Loader2 className="h-4 w-4 animate-spin" /> Đang tải...
                </p> : quote ? <ConversionQuoteSummary quote={quote} />
                  : <p role="alert" className="text-sm text-red-600">{currentQuoteResult?.error}</p>}
              </div>

              {/* Assignment Team Dropdowns with Hierarchy Suggestions */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-zinc-400" />
                    <span>Phân công nhân sự phụ trách</span>
                  </label>
                  {(managerId || assigneeId) && (
                    <button
                      type="button"
                      onClick={() => {
                        setManagerId("");
                        setAssigneeId("");
                      }}
                      className="text-[11px] text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Đặt lại</span>
                    </button>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  {/* 1. Manager: Kế toán trưởng */}
                  <div>
                    <label className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 block mb-1">
                      Kế toán trưởng
                    </label>
                    <select
                      value={managerId}
                      onChange={(e) => handleManagerChange(e.target.value)}
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-2 text-xs focus:outline-none focus:border-brand-500 font-medium"
                    >
                      <option value="">— Chọn Kế toán trưởng —</option>
                      {primaryManagers.length > 0 && (
                        <optgroup label={`Ban Quản lý & Kế toán trưởng (${primaryManagers.length})`}>
                          {primaryManagers.map((a) => (
                            <option key={a.id} value={a.id}>
                              {formatAssigneeLabel(a)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {otherManagers.length > 0 && (
                        <optgroup label={`Nhân sự khác (${otherManagers.length})`}>
                          {otherManagers.map((a) => (
                            <option key={a.id} value={a.id}>
                              {formatAssigneeLabel(a)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>

                  {/* 2. Assignee: Kế toán viên */}
                  <div>
                    <label className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 block mb-1">
                      Kế toán viên
                    </label>
                    <select
                      value={assigneeId}
                      onChange={(e) => handleAssigneeChange(e.target.value)}
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-2 text-xs focus:outline-none focus:border-brand-500 font-medium"
                    >
                      <option value="">— Chọn Kế toán viên —</option>
                      {suggestedSubordinates.length > 0 && (
                        <optgroup
                          label={
                            selectedManager
                              ? `Cấp dưới trực thuộc ${selectedManager.name} (${suggestedSubordinates.length})`
                              : `Đội ngũ Kế toán viên (${suggestedSubordinates.length})`
                          }
                        >
                          {suggestedSubordinates.map((a) => (
                            <option key={a.id} value={a.id}>
                              {formatAssigneeLabel(a, selectedManager)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {otherAssignees.length > 0 && (
                        <optgroup label={`Nhân sự khác (${otherAssignees.length})`}>
                          {otherAssignees.map((a) => (
                            <option key={a.id} value={a.id}>
                              {formatAssigneeLabel(a)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>


                </div>

                {/* Cảnh báo nếu Kế toán viên không thuộc đội ngũ của Kế toán trưởng đã chọn */}
                {managerId && assigneeId && !isAssigneeUnderManager && (
                  <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg dark:bg-amber-950/40 dark:border-amber-800/60 text-orange-800 dark:text-amber-300 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate">
                        Lưu ý: <strong>{selectedAssignee?.name}</strong> không thuộc đội ngũ của <strong>{selectedManager?.name}</strong>.
                      </span>
                    </div>
                    {suggestedManagerForAssignee && suggestedManagerForAssignee.id !== managerId && (
                      <button
                        type="button"
                        onClick={() => {
                          setManagerId(suggestedManagerForAssignee.id);

                        }}
                        className="px-2 py-1 rounded-lg bg-amber-200/80 dark:bg-amber-900/60 text-amber-900 dark:text-amber-100 font-medium text-[11px] hover:bg-amber-300 dark:hover:bg-amber-800 transition-colors shrink-0 cursor-pointer"
                      >
                        Đổi KTT sang {suggestedManagerForAssignee.name} ?
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Handover Note */}
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 block">
                  Ghi chú
                </label>
                <textarea
                  rows={2}
                  value={handoverNote}
                  onChange={(e) => setHandoverNote(e.target.value)}
                  placeholder="Ví dụ: Khách yêu cầu xuất hóa đơn ngày 25 hàng tháng, ưu đãi miễn phí lập tờ khai ban đầu..."
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-brand-500 resize-none"
                />
              </div>

              <div className="rounded-xl border border-amber-500 dark:border-amber-800/60 dark:bg-amber-950/40 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5 shadow-xs">
                <div className="space-y-1">
                  <p className="font-bold">
                    Lưu ý quan trọng:
                  </p>
                  <p className="leading-relaxed">
                    Hệ thống tạo hoặc liên kết <strong>Hồ sơ Khách hàng</strong> và tạo <strong>Hợp đồng nháp từ báo giá</strong>. Cơ hội sẽ được khóa sau khi chốt. Dịch vụ mới chỉ được kích hoạt khi hợp đồng có hiệu lực.
                  </p>
                </div>
              </div>
            </form>
          )}

        </div>

        {/* Modal Buttons Footer (Pinned at bottom) */}
        <div className="shrink-0 flex items-center justify-between px-5 py-3.5 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/40">
          <div>
            {step > 1 && (
              <button
                type="button"
                onClick={handlePrev}
                disabled={isSubmitting}
                className="flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-650 dark:text-zinc-350 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Quay lại</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
            >
              Hủy
            </button>

            {step < 3 ? (
              <button
                type="button"
                onClick={handleNext}
                disabled={isCheckingTax || isSubmitting}
                className="flex items-center gap-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 active:bg-brand-700 text-white font-semibold text-sm px-4.5 py-2   transition-all disabled:opacity-50 cursor-pointer"
              >
                {isCheckingTax ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Đang kiểm tra...</span>
                  </>
                ) : (
                  <>
                    <span>Tiếp tục</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={isSubmitting || !quote || Boolean(quote.issue)}
                className="flex items-center gap-2 rounded-lg bg-brand-500 hover:bg-brand-600 active:bg-brand-700 text-white font-semibold text-sm px-5 py-2   transition-all disabled:opacity-50 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Đang hoàn tất...</span>
                  </>
                ) : (
                  <>
                    <span>Xác nhận & Tạo HĐ</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {showDuplicateWarning && duplicateCustomer && (
          <div className="absolute inset-0 bg-white dark:bg-zinc-950 p-6 flex flex-col justify-between z-20 animate-in fade-in duration-200 overflow-y-auto">
            <div className="space-y-4">
              <h3 className="font-bold text-lg text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                ⚠️ Phát hiện trùng khớp thông tin
              </h3>
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                Hệ thống phát hiện Mã số thuế / CCCD này đã thuộc về khách hàng:
              </p>
              <div className="p-4 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <span className="text-sm font-bold block text-zinc-900 dark:text-zinc-100">
                  {duplicateCustomer.name}
                </span>
                <span className="text-xs text-zinc-500 block mt-1">
                  Mã KH: {duplicateCustomer.fileCode || "—"}
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Để tránh sai sót dữ liệu và trùng lặp hồ sơ, vui lòng xác nhận bạn có muốn LIÊN KẾT cơ hội này với khách hàng đã tồn tại hay không.
              </p>
            </div>
            <div className="flex items-center gap-3 mt-4 border-t border-zinc-100 dark:border-zinc-800 pt-4">
              <button
                type="button"
                onClick={() => {
                  setShowDuplicateWarning(false);
                  setDuplicateCustomer(null);
                }}
                className="w-1/2 rounded-lg border border-zinc-200 dark:border-zinc-800 px-4 py-2.5 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-300"
              >
                Quay lại chỉnh sửa
              </button>
              <button
                type="button"
                onClick={() => {
                  setLinkMode("EXISTING");
                  setLinkedCustomerId(duplicateCustomer.id);
                  setShowDuplicateWarning(false);
                  setDuplicateCustomer(null);
                  setQuoteReloadKey((value) => value + 1);
                  setStep(3); // Link and proceed to Step 3!
                }}
                className="w-1/2 rounded-lg bg-brand-500 hover:bg-brand-600 active:bg-brand-700 text-white font-semibold text-xs px-4 py-2.5  "
              >
                Có, liên kết & Tiếp tục
              </button>
            </div>
          </div>
        )}


      </div>
    </div>
  );
}
