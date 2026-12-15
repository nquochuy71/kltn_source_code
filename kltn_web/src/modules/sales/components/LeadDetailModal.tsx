"use client";

import { classifyQuoteService, inferTaxPeriodFromQuoteItems } from "../lib/quote-tax-period";
import { confirmServiceWarning, withServiceConfirmation } from "../lib/confirm-service-warning";

import { useState, useEffect, useRef, useMemo, type ReactNode } from "react";
import {
  X,
  ArrowLeft,
  Save,
  Trash2,
  Building2,
  User,
  Phone,
  Mail,
  Sparkles,
  Store,
  MapPin,
  Briefcase,
  FileText,
  FileSpreadsheet,
  Users,
  Clock,
  RotateCcw,
  AlertCircle,
  Receipt,
  CheckCircle2,
  Search,
  Check,
  ExternalLink,
  ChevronDown,
  UserCheck,
  Loader2,
  Lock,
} from "lucide-react";
import Link from "next/link";
import {
  updateLeadAction,
  deleteLeadAction,
  getCustomersDropdownAction,
  getLeadActivityLogsAction,
  lookupTaxPayerAction,
} from "../actions";
import { LeadQuoteTab } from "./LeadQuoteTab";
import { getLeadForQuoteAction } from "../quote-actions";
import { getQuotedStageIssue } from "../lib/quote-readiness";
import { CustomerTaxSuggestion } from "./CustomerTaxSuggestion";
import { toast } from "sonner";
import * as Dialog from "@radix-ui/react-dialog";
import type { SerializedLead } from "./LeadCard";
import { CustomFieldsFormSection } from "@/components/custom-fields/CustomFieldsFormSection";
import { CustomFieldDefinitionDto } from "@/lib/custom-fields/types";
import type { QuoteItem, ServiceCatalogItem } from "./QuoteItemsFormSection";
import { CustomerType, ServiceStatus, OnboardingStatus } from "@prisma/client";
import { DateField } from "@/components/ui/date-field";
import { PeriodPicker } from "./PeriodPicker";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

type CustomerDropdownItem = {
  id: string;
  fileCode: string | null;
  name: string;
  taxCode: string | null;
  identityCard: string | null;
  legalRepName?: string | null;
  legalRepTitle?: string | null;
  customerType: string;
  serviceStatus?: ServiceStatus | null;
  onboardingStatus?: OnboardingStatus | null;
  address: string | null;
  businessField: string | null;
  vatMethod: string | null;
  taxPeriod: string | null;
  firstTaxPeriod: string | null;
  accountingSoft: string | null;
  invoiceSoft: string | null;
  estimatedDocuments: number | null;
  employeeCount: number | null;
  hasPayrollBhxh: boolean | null;
  priorAccountingStatus: string | null;
  priorTaxObligation: string | null;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  establishedAt?: string | Date | null;
  taxAgent?: string | null;
  annualRevenueRange?: string | null;
  hasImportExport?: boolean | null;
  hasBranchesOrPos?: boolean | null;
};

// Parse billingType from note field: "[ONEOFF] Some note" → { billingType: "ONEOFF", note: "Some note" }
function parseBillingType(note: string | null): { billingType: QuoteItem["billingType"]; note: string } {
  if (!note) return { billingType: "ONEOFF", note: "" };
  const match = note.match(/^\[(ONEOFF|RECURRING|MILESTONE)\]\s*(.*)/);
  if (match) {
    return {
      billingType: match[1] as QuoteItem["billingType"],
      note: match[2] || "",
    };
  }
  return { billingType: "ONEOFF", note };
}

function formatDateTime(dateStr?: string | Date | null) {
  if (!dateStr) return "—";
  try {
    const d = new Date(dateStr);
    return d.toLocaleString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(dateStr);
  }
}

const statusConfig: Record<string, { label: string; color: string }> = {
  NEW: { label: "Mới tiếp nhận", color: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700" },
  QUALIFYING: { label: "Đang tư vấn", color: "bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300 border-blue-200 dark:border-blue-800" },
  QUOTED: { label: "Đã gửi báo giá", color: "bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300 border-purple-200 dark:border-purple-800" },
  WAITING_SIGN: { label: "Chờ ký HĐ", color: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 border-amber-200 dark:border-amber-800" },
  WON: { label: "Thành công", color: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800" },
  LOST: { label: "Thất bại", color: "bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300 border-red-200 dark:border-red-800" },
};

function LeadDetailFrame({ presentation, isOpen, onClose, children }: {
  presentation: "drawer" | "page"; isOpen: boolean; onClose: () => void; children: ReactNode;
}) {
  if (presentation === "page") return <section className="flex min-w-0 flex-col rounded-lg border border-zinc-200 bg-white">{children}</section>;
  return <Sheet open={isOpen} onOpenChange={(open) => !open && onClose()}>
    <SheetContent side="right" className="w-full md:w-[920px] lg:w-[1150px] xl:w-[1280px] max-w-[95vw] p-0 flex flex-col h-full bg-white dark:bg-zinc-950 border-l border-zinc-200 dark:border-zinc-800 shadow-2xl">
      {children}
    </SheetContent>
  </Sheet>;
}

export function LeadDetailModal({
  presentation = "drawer",
  initialTab = "essential",
  canEdit = true,
  canQuote = true,
  canDelete = false,
  isOpen,
  onClose,
  lead,
  assignees,
  customFieldDefinitions = [],
  catalog = [],
  onSuccess,
}: {
  presentation?: "drawer" | "page";
  initialTab?: "essential" | "quote" | "tax" | "history";
  canEdit?: boolean;
  canQuote?: boolean;
  canDelete?: boolean;
  isOpen: boolean;
  onClose: () => void;
  lead: SerializedLead | null;
  assignees: {
    id: string;
    name: string;
    role: string;
    email?: string | null;
    departmentName?: string | null;
  }[];
  customFieldDefinitions?: CustomFieldDefinitionDto[];
  catalog?: ServiceCatalogItem[];
  onSuccess: () => void;
}) {
  const [activeTab, setActiveTab] = useState<"essential" | "quote" | "tax" | "history">(initialTab);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isQuoteBusy, setIsQuoteBusy] = useState(false);
  const [unsavedSection, setUnsavedSection] = useState<"essential" | "tax" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Searchable Combobox Assignee State
  const defaultAssigneeId = useMemo(() => {
    const leadAssigneeId = lead?.assignee?.id;
    if (leadAssigneeId && assignees.some((u) => u.id === leadAssigneeId)) {
      return leadAssigneeId;
    }
    return assignees[0]?.id || "";
  }, [lead?.assignee?.id, assignees]);

  const [manualAssigneeId, setManualAssigneeId] = useState<string | null>(null);
  const selectedAssigneeId = manualAssigneeId !== null ? manualAssigneeId : defaultAssigneeId;
  const setSelectedAssigneeId = (id: string) => setManualAssigneeId(id);

  const [isAssigneeDropdownOpen, setIsAssigneeDropdownOpen] = useState(false);
  const [assigneeSearchQuery, setAssigneeSearchQuery] = useState("");
  const assigneeDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        assigneeDropdownRef.current &&
        !assigneeDropdownRef.current.contains(event.target as Node)
      ) {
        setIsAssigneeDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const filteredAssignees = useMemo(() => {
    const q = assigneeSearchQuery.trim().toLowerCase();
    if (!q) return assignees;
    return assignees.filter((u) => {
      const matchName = u.name.toLowerCase().includes(q);
      const matchRole = u.role.toLowerCase().includes(q);
      const matchEmail = (u.email || "").toLowerCase().includes(q);
      const matchDept = (u.departmentName || "").toLowerCase().includes(q);
      return matchName || matchRole || matchEmail || matchDept;
    });
  }, [assignees, assigneeSearchQuery]);

  const currentAssignee = useMemo(() => {
    return assignees.find((u) => u.id === selectedAssigneeId) || assignees[0];
  }, [assignees, selectedAssigneeId]);

  const [customers, setCustomers] = useState<CustomerDropdownItem[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(lead?.linkedCustomerId || "");
  const [customerSearchQuery, setCustomerSearchQuery] = useState("");
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);
  const customerDropdownRef = useRef<HTMLDivElement>(null);
  const [customerType, setCustomerType] = useState<CustomerType>(
    (lead?.customerType as CustomerType) || CustomerType.DOANH_NGHIEP
  );
  const formRef = useRef<HTMLFormElement>(null);

  // Activity logs for tab 3
  const [activityLogs, setActivityLogs] = useState<Array<{
    id: string;
    actionLabel: string;
    displaySummary: string;
    createdAt: string;
    user: { name: string } | null;
  }>>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);

  useEffect(() => {
    if (isOpen) {
      getCustomersDropdownAction().then((res) => {
        if (res.success && res.data) {
          setCustomers(res.data as unknown as CustomerDropdownItem[]);
        }
      });
    }
  }, [isOpen]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        customerDropdownRef.current &&
        !customerDropdownRef.current.contains(event.target as Node)
      ) {
        setIsCustomerDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // Preload activity logs when modal opens
  useEffect(() => {
    let isMounted = true;
    if (isOpen && lead) {
      getLeadActivityLogsAction(lead.id).then((res) => {
        if (isMounted && res.success && res.data) {
          setActivityLogs(res.data);
        }
      });
    }
    return () => {
      isMounted = false;
    };
  }, [isOpen, lead]);

  // Initialize custom fields values from lead
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, any>>({});

  // Initialize quote items from lead.items with status and cancel info
  const [quoteItems, setQuoteItems] = useState<QuoteItem[]>(() => {
    if (!lead) return [];
    return lead.items.map((it) => {
      const { billingType, note } = parseBillingType(it.note);
      return {
        id: it.id,
        applicablePeriod: it.applicablePeriod ?? undefined,
        serviceCatalogId: it.serviceCatalogId || undefined,
        serviceName: it.serviceName,
        billingType: it.billingType || billingType,
        scopeIncluded: it.scopeIncluded ?? undefined,
        scopeExcluded: it.scopeExcluded ?? undefined,
        documentVolume: it.documentVolume ?? undefined,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        amount: it.amount,
        note,
        status: (it.status as "ACTIVE" | "REMOVED") || "ACTIVE",
        cancelReason: it.cancelReason || null,
        cancelledAt: it.cancelledAt ? (it.cancelledAt instanceof Date ? it.cancelledAt.toISOString() : String(it.cancelledAt)) : null,
        cancelledById: it.cancelledById || null,
      };
    });
  });

  const [discountPercent, setDiscountPercent] = useState<number>(lead?.discountPercent ?? 0);
  const [vatPercent, setVatPercent] = useState<number>(lead?.vatPercent ?? 10);
  const [paymentTerms, setPaymentTerms] = useState(lead?.paymentTerms ?? "");
  const [taxPeriod, setTaxPeriod] = useState<string>(lead?.taxPeriod || "QUY");
  const [title, setTitle] = useState<string>(lead?.title || "");
  const [isTitleManualEdited, setIsTitleManualEdited] = useState<boolean>(false);
  const [employeeCount, setEmployeeCount] = useState<string>(
    lead?.employeeCount !== null && lead?.employeeCount !== undefined ? String(lead.employeeCount) : ""
  );
  const initialCustomFields = (lead?.customFields as Record<string, unknown>) || {};
  const [hasPayrollBhxh, setHasPayrollBhxh] = useState<string>(
    initialCustomFields.payrollBhxhStatus === "CHUA_RO" || lead?.hasPayrollBhxh === null || lead?.hasPayrollBhxh === undefined
      ? "CHUA_RO"
      : String(lead?.hasPayrollBhxh)
  );
  const [annualRevenueRange, setAnnualRevenueRange] = useState<string>((initialCustomFields.annualRevenueRange as string) || "CHUA_RO");
  const [hasImportExport, setHasImportExport] = useState<string>(
    initialCustomFields.hasImportExport === true || initialCustomFields.hasImportExport === "true"
      ? "true"
      : initialCustomFields.hasImportExport === false || initialCustomFields.hasImportExport === "false"
      ? "false"
      : "CHUA_RO"
  );
  const [hasBranchesOrPos, setHasBranchesOrPos] = useState<string>(
    initialCustomFields.hasBranchesOrPos === true || initialCustomFields.hasBranchesOrPos === "true"
      ? "true"
      : initialCustomFields.hasBranchesOrPos === false || initialCustomFields.hasBranchesOrPos === "false"
      ? "false"
      : "CHUA_RO"
  );
  const [isLookingUpTax, setIsLookingUpTax] = useState(false);

  const handleTaxLookup = async () => {
    const form = formRef.current;
    if (!form) return;
    const currentTaxCode = (form.taxCode?.value || "").trim().replace(/[^0-9]/g, "");
    if (!currentTaxCode || (currentTaxCode.length !== 10 && currentTaxCode.length !== 12 && currentTaxCode.length !== 13)) {
      toast.error("Vui lòng nhập Mã số thuế / CCCD gồm 10, 12 hoặc 13 chữ số để tra cứu (Thông tư 90/2026/TT-BTC)");
      return;
    }
    setIsLookingUpTax(true);
    try {
      const res = await lookupTaxPayerAction(currentTaxCode);
      if (res.success && res.data) {
        setUnsavedSection("essential");
        const d = res.data;
        if (d.name && form.companyName) {
          form.companyName.value = d.name;
        }
        if (d.legalRep && lead) {
          const repName = d.legalRep;
          setLegalRep((current) => ({ leadId: lead.id, name: repName, title: current?.leadId === lead.id ? current.title : lead.legalRepTitle ?? "" }));
        }
        if (d.address && form.address) {
          form.address.value = d.address;
        }
        if (d.taxDepartment && form.taxAgent) {
          form.taxAgent.value = d.taxDepartment;
        }
        if (d.orgType) {
          if (d.orgType.toLowerCase().includes("hộ kinh doanh")) {
            setCustomerType(CustomerType.HO_KINH_DOANH);
          } else {
            setCustomerType(CustomerType.DOANH_NGHIEP);
          }
        }

        if (d.existingCustomer) {
          toast.warning(
            `MST [${d.taxID}] đã thuộc hồ sơ khách hàng: ${d.existingCustomer.name} (${d.existingCustomer.fileCode || "Chưa có mã"}). Bạn nên chọn 'Liên kết khách hàng' ở tab 1!`
          );
        } else if (res.warning) {
          toast.warning(res.warning);
        } else {
          toast.success(`Đã lấy thông tin NNT: ${d.name}`);
        }
      } else {
        toast.error(res.error || "Không tìm thấy thông tin Người nộp thuế");
      }
    } catch {
      toast.error("Lỗi khi kết nối dịch vụ tra cứu mã số thuế");
    } finally {
      setIsLookingUpTax(false);
    }
  };
  const establishedAtInitial = (() => {
    if (!lead?.establishedAt) return "";
    try {
      const d = new Date(lead.establishedAt);
      if (isNaN(d.getTime())) return "";
      return d.toISOString().split("T")[0];
    } catch {
      return "";
    }
  })();
  const [establishedAt, setEstablishedAt] = useState<string>(establishedAtInitial);
  const employeeCountInputRef = useRef<HTMLInputElement>(null);

  const handlePayrollBhxhChange = (val: string) => {
    setHasPayrollBhxh(val);
    if (val === "true") {
      setTimeout(() => {
        employeeCountInputRef.current?.focus();
      }, 50);
    } else {
      setEmployeeCount("");
    }
  };

  const handleEmployeeCountChange = (val: string) => {
    setEmployeeCount(val);
    const num = Number(val);
    if (val !== "" && !isNaN(num) && num > 0) {
      if (hasPayrollBhxh !== "true") {
        setHasPayrollBhxh("true");
      }
    } else if (val === "" || num === 0) {
      if (hasPayrollBhxh !== "false") {
        setHasPayrollBhxh("false");
      }
    }
  };

  const handleEmployeeCountContainerClick = () => {
    if (hasPayrollBhxh !== "true") {
      setHasPayrollBhxh("true");
      setTimeout(() => {
        employeeCountInputRef.current?.focus();
      }, 50);
    }
  };

  const selectedCust = customers.find((c) => c.id === selectedCustomerId) || null;

  const filteredCustomers = useMemo(() => {
    if (!customerSearchQuery.trim()) {
      return customers.slice(0, 10);
    }
    const q = customerSearchQuery.trim().toLowerCase();
    return customers.filter((c) => {
      const matchCode = c.fileCode?.toLowerCase().includes(q);
      const matchName = c.name?.toLowerCase().includes(q);
      const matchTax = c.taxCode?.toLowerCase().includes(q);
      const matchIdCard = c.identityCard?.toLowerCase().includes(q);
      const matchPhone = c.contactPhone?.toLowerCase().includes(q);
      return Boolean(matchCode || matchName || matchTax || matchIdCard || matchPhone);
    });
  }, [customers, customerSearchQuery]);

  // Phân tích cơ cấu dịch vụ (service mix) để động hóa form khảo sát
  const serviceMix = useMemo(() => {
    const active = quoteItems.filter((it) => it.status !== "REMOVED");
    const kinds = active.map((it) => classifyQuoteService(it, catalog.find((c) => c.id === it.serviceCatalogId)));
    const hasYearly = kinds.includes("YEARLY");
    const hasOneOff = kinds.includes("ONEOFF");
    const hasRecurring = kinds.includes("THANG") || kinds.includes("QUY");
    const isAllOneOff = kinds.length > 0 && kinds.every((kind) => kind === "ONEOFF" || kind === "YEARLY");
    const isAllYearly = isAllOneOff && !hasOneOff;
    const isCombo = hasRecurring && (hasYearly || hasOneOff);
    return { isAllOneOff, isAllYearly, hasRecurring, hasOneOff, isCombo };
  }, [quoteItems, catalog]);

  // Helper hàm sinh tên cơ hội theo danh mục dịch vụ chọn và tên khách hàng
  const formatServicesTitle = (items: QuoteItem[], customerName?: string | null) => {
    const activeItems = items.filter((it) => it.status !== "REMOVED" && it.serviceName.trim());
    if (activeItems.length === 0) return "";
    let sTitle = "";
    if (activeItems.length === 1) {
      sTitle = activeItems[0].serviceName;
    } else if (activeItems.length === 2) {
      const combined = `${activeItems[0].serviceName} & ${activeItems[1].serviceName}`;
      sTitle = combined.length <= 55 ? combined : `${activeItems[0].serviceName} (+1 DV khác)`;
    } else {
      sTitle = `${activeItems[0].serviceName} (+${activeItems.length - 1} DV khác)`;
    }

    if (customerName && customerName.trim()) {
      return `[${customerName.trim()}] ${sTitle}`;
    }
    return sTitle;
  };

  // Sync state with lead when it changes
  const [prevLeadId, setPrevLeadId] = useState<string | null>(null);
  if (lead && lead.id !== prevLeadId) {
    setPrevLeadId(lead.id);
    setTitle(lead.title);
    setIsTitleManualEdited(false);
    setEmployeeCount(lead.employeeCount !== null && lead.employeeCount !== undefined ? String(lead.employeeCount) : "");
    const leadCustom = (lead.customFields as Record<string, unknown>) || {};
    setHasPayrollBhxh(
      leadCustom.payrollBhxhStatus === "CHUA_RO" || lead.hasPayrollBhxh === null || lead.hasPayrollBhxh === undefined
        ? "CHUA_RO"
        : String(lead.hasPayrollBhxh)
    );
    setAnnualRevenueRange((leadCustom.annualRevenueRange as string) || "CHUA_RO");
    setHasImportExport(
      leadCustom.hasImportExport === true || leadCustom.hasImportExport === "true"
        ? "true"
        : leadCustom.hasImportExport === false || leadCustom.hasImportExport === "false"
        ? "false"
        : "CHUA_RO"
    );
    setHasBranchesOrPos(
      leadCustom.hasBranchesOrPos === true || leadCustom.hasBranchesOrPos === "true"
        ? "true"
        : leadCustom.hasBranchesOrPos === false || leadCustom.hasBranchesOrPos === "false"
        ? "false"
        : "CHUA_RO"
    );
    if (lead.establishedAt) {
      try {
        const d = new Date(lead.establishedAt);
        setEstablishedAt(isNaN(d.getTime()) ? "" : d.toISOString().split("T")[0]);
      } catch {
        setEstablishedAt("");
      }
    } else {
      setEstablishedAt("");
    }
    setSelectedCustomerId(lead.linkedCustomerId || "");
    setCustomerType((lead.customerType as CustomerType) || CustomerType.DOANH_NGHIEP);
    setTaxPeriod(lead.taxPeriod || "QUY");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    setCustomFieldValues(lead.customFields ? (lead.customFields as Record<string, any>) : {});
    setPaymentTerms(lead.paymentTerms ?? "");
    setDiscountPercent(lead.discountPercent ?? 0);
    setVatPercent(lead.vatPercent ?? 10);
    setQuoteItems(
      lead.items.map((it) => {
        const { billingType, note } = parseBillingType(it.note);
        return {
          id: it.id,
          applicablePeriod: it.applicablePeriod ?? undefined,
        serviceCatalogId: it.serviceCatalogId || undefined,
          serviceName: it.serviceName,
          billingType: it.billingType || billingType,
        scopeIncluded: it.scopeIncluded ?? undefined,
        scopeExcluded: it.scopeExcluded ?? undefined,
        documentVolume: it.documentVolume ?? undefined,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          amount: it.amount,
          note,
          status: (it.status as "ACTIVE" | "REMOVED") || "ACTIVE",
          cancelReason: it.cancelReason || null,
          cancelledAt: it.cancelledAt ? (it.cancelledAt instanceof Date ? it.cancelledAt.toISOString() : String(it.cancelledAt)) : null,
          cancelledById: it.cancelledById || null,
        };
      })
    );
  }

  const handleCustomerSelect = (customerId: string, suggestion?: CustomerDropdownItem) => {
    setUnsavedSection("essential");
    setSelectedCustomerId(customerId);
    setCustomerSearchQuery("");
    setIsCustomerDropdownOpen(false);

    const form = formRef.current;
    if (!form) return;

    if (!customerId) {
      setCustomerType(CustomerType.DOANH_NGHIEP);
      return;
    }

    const cust = suggestion ?? customers.find((c) => c.id === customerId);
    if (!cust) return;

    // 1. Phân loại & Pháp lý cơ bản
    if (cust.customerType) {
      setCustomerType(cust.customerType as CustomerType);
    }
    if (form.companyName) form.companyName.value = cust.name || "";
    if (form.taxCode) form.taxCode.value = cust.taxCode || cust.identityCard || "";
    if (form.identityCard) form.identityCard.value = cust.identityCard || "";
    if (lead) setLegalRep({ leadId: lead.id, name: cust.legalRepName ?? "", title: cust.legalRepTitle ?? "" });
    if (form.contactName) form.contactName.value = cust.contactName || "";
    if (form.contactPhone) form.contactPhone.value = cust.contactPhone || "";
    if (form.contactEmail) form.contactEmail.value = cust.contactEmail || "";

    // 2. Thông tin thuế & kế toán bổ sung
    if (form.address) form.address.value = cust.address || "";
    if (form.businessField) form.businessField.value = cust.businessField || "";
    if (form.vatMethod) form.vatMethod.value = cust.vatMethod || "CHUA_RO";
    if (form.accountingSoft) form.accountingSoft.value = cust.accountingSoft || "";
    if (form.invoiceSoft) form.invoiceSoft.value = cust.invoiceSoft || "";
    if (form.estimatedDocuments) form.estimatedDocuments.value = cust.estimatedDocuments == null ? "" : String(cust.estimatedDocuments);
    if (form.priorAccountingStatus) form.priorAccountingStatus.value = cust.priorAccountingStatus || "";
    if (form.priorTaxObligation) form.priorTaxObligation.value = cust.priorTaxObligation || "";
    if (form.taxAgent) form.taxAgent.value = cust.taxAgent || "";
    if (cust.establishedAt) {
      try {
        const d = new Date(cust.establishedAt);
        if (!isNaN(d.getTime())) {
          setEstablishedAt(d.toISOString().split("T")[0]);
        }
      } catch {}
    }
    if (cust.annualRevenueRange) {
      setAnnualRevenueRange(cust.annualRevenueRange);
    }
    if (cust.hasImportExport !== undefined && cust.hasImportExport !== null) {
      setHasImportExport(cust.hasImportExport ? "true" : "false");
    }
    if (cust.hasBranchesOrPos !== undefined && cust.hasBranchesOrPos !== null) {
      setHasBranchesOrPos(cust.hasBranchesOrPos ? "true" : "false");
    }

    // 3. States: taxPeriod, hasPayrollBhxh, employeeCount
    if (cust.taxPeriod) {
      setTaxPeriod(cust.taxPeriod);
    }
    const hasBhxh = cust.hasPayrollBhxh === true;
    setHasPayrollBhxh(hasBhxh ? "true" : "false");
    setEmployeeCount(cust.employeeCount == null ? (hasBhxh ? "1" : "") : String(cust.employeeCount));

    // Tự động gợi ý tên cơ hội nếu chưa chỉnh sửa thủ công
    if (!isTitleManualEdited) {
      const generated = formatServicesTitle(quoteItems, cust.name);
      if (generated) {
        setTitle(generated);
      }
    }
  };

  const [legalRep, setLegalRep] = useState<{ leadId: string; name: string; title: string }>();
  const representative = legalRep?.leadId === lead?.id ? legalRep : undefined;
  const [taxSuggestionInput, setTaxSuggestionInput] = useState("");

  if (!isOpen || !lead) return null;

  // Grand total from active quote items exclusively
  const activeQuoteItems = quoteItems.filter((it) => it.status !== "REMOVED");
  const removedQuoteItems = quoteItems.filter((it) => it.status === "REMOVED");
  const persistedRemovedItems = (lead.items || []).filter((it) => it.status === "REMOVED");
  const subtotal = activeQuoteItems.reduce((sum, it) => sum + it.amount, 0);
  const discountAmount = Math.round((subtotal * discountPercent) / 100);
  const afterDiscount = subtotal - discountAmount;
  const vatAmount = Math.round((afterDiscount * vatPercent) / 100);
  const grandTotal = afterDiscount + vatAmount;
  const surveyIssue = getQuotedStageIssue({ ...lead, items: quoteItems, value: grandTotal },
    inferTaxPeriodFromQuoteItems(quoteItems, catalog) ?? lead.taxPeriod);

    const buildFormData = (form: HTMLFormElement) => {
    const formData = new FormData(form);
    formData.set("legalRepName", representative?.name ?? lead?.legalRepName ?? "");
    formData.set("legalRepTitle", representative?.title ?? lead?.legalRepTitle ?? "");
    if (selectedAssigneeId) {
      formData.set("assigneeId", selectedAssigneeId);
    }
    formData.set("establishedAt", establishedAt);
    const mergedCustomFields = {
      ...customFieldValues,
      annualRevenueRange,
      hasImportExport: hasImportExport === "CHUA_RO" ? "CHUA_RO" : hasImportExport === "true",
      hasBranchesOrPos: hasBranchesOrPos === "CHUA_RO" ? "CHUA_RO" : hasBranchesOrPos === "true",
      payrollBhxhStatus: hasPayrollBhxh === "CHUA_RO" ? "CHUA_RO" : undefined,
    };
    formData.set("hasPayrollBhxh", hasPayrollBhxh === "CHUA_RO" ? "false" : hasPayrollBhxh);
    formData.set("customFields", JSON.stringify(mergedCustomFields));
    return formData;
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (activeTab === "quote" || isQuoteBusy) return;
    const activeItems = quoteItems.filter((it) => it.status !== "REMOVED");
    if (["QUOTED", "WAITING_SIGN", "WON"].includes(lead.status) && activeItems.length === 0) {
      toast.error("Cơ hội ở trạng thái Báo giá / Chờ ký bắt buộc phải có ít nhất 1 dòng dịch vụ có hiệu lực.");
      return;
    }

    if (hasPayrollBhxh === "true") {
      const count = Number(employeeCount);
      if (!employeeCount || isNaN(count) || count < 1) {
        toast.error("Doanh nghiệp có phát sinh lao động đóng BHXH bắt buộc phải nhập số lượng lao động từ 1 trở lên.");
        return;
      }
    }

    setIsSubmitting(true);
    const formData = buildFormData(e.currentTarget);

    try {
      const res = await confirmServiceWarning((warning) => updateLeadAction(lead.id, withServiceConfirmation(formData, warning)));
      if (res.success) {
        toast.success(res.message);
        setUnsavedSection(null);
        onSuccess();
        if (presentation !== "page") onClose();
      } else {
        toast.error(res.error || "Không thể cập nhật cơ hội bán hàng");
      }
    } catch {
      toast.error("Không thể kết nối đến máy chủ.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    setIsDeleting(true);

    try {
      const res = await deleteLeadAction(lead.id);
      if (res.success) {
        toast.success(res.message);
        setConfirmDelete(false);
        onSuccess();
        onClose();
      } else {
        toast.error(res.error || "Không thể xóa cơ hội bán hàng");
      }
    } catch {
      toast.error("Không thể kết nối đến máy chủ.");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRestoreItemFromHistory = (itemIndexOrId: number | string) => {
    setQuoteItems((prev) =>
      prev.map((it, idx) => {
        if (typeof itemIndexOrId === "number" ? idx === itemIndexOrId : it.id === itemIndexOrId) {
          return {
            ...it,
            status: "ACTIVE",
            cancelReason: null,
            cancelledAt: null,
          };
        }
        return it;
      })
    );
    setActiveTab("quote");
    toast.success("Đã chọn lại dịch vụ. Bấm Lưu báo giá để ghi nhận.");
  };



  const currentStatus = statusConfig[lead.status] || {
    label: lead.status,
    color: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 border-zinc-200",
  };
  const isLocked = !canEdit || lead.status === "WON" || lead.status === "LOST";
  const crmCustomer = selectedCust || (lead.linkedCustomer?.id === selectedCustomerId ? lead.linkedCustomer : null);
  const Title = presentation === "page" ? "h1" : SheetTitle;
  const tabClassName = (key: typeof activeTab) =>
    "inline-flex shrink-0 items-center gap-2 border-x border-t px-4 py-3 text-sm focus-visible:outline-brand-500 "
    + (activeTab === key ? "border-zinc-200 border-t-brand-600 bg-white text-brand-700"
      : "border-transparent text-zinc-500 hover:bg-zinc-50");

  return (
    <LeadDetailFrame presentation={presentation} isOpen={isOpen} onClose={onClose}>
        <Dialog.Root open={confirmDelete} onOpenChange={(open) => { if (!isDeleting) setConfirmDelete(open); }}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/50" />
            <Dialog.Content className="fixed left-1/2 top-1/2 z-[61] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg bg-white p-6 shadow-xl">
              <Dialog.Title className="font-semibold">Xác nhận xóa lead</Dialog.Title>
              <Dialog.Description className="mt-2 text-sm text-zinc-600">
                Bạn có chắc chắn muốn xóa cơ hội bán hàng “{lead.title}”?
              </Dialog.Description>
              <div className="mt-5 flex justify-end gap-2">
                <Dialog.Close type="button" disabled={isDeleting} autoFocus className="rounded border px-3 py-2 text-sm">Hủy</Dialog.Close>
                <button type="button" disabled={isDeleting} onClick={() => void handleDelete()}
                  className="rounded bg-red-600 px-3 py-2 text-sm text-white disabled:opacity-60">Xóa</button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-4 shrink-0 bg-zinc-50/50 dark:bg-zinc-900/40">
          <div className="flex items-center gap-3">
            {presentation === "page" && <Link href="/sales" aria-label="Quay lại danh sách cơ hội"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 text-zinc-600 hover:bg-zinc-100">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Link>}
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <Title className="text-base font-bold text-zinc-900 dark:text-zinc-50">
                  Chi tiết Cơ hội
                </Title>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold border ${currentStatus.color}`}
                >
                  {currentStatus.label}
                </span>
              </div>
            </div>
          </div>
          {/* Opportunity actions */}
          {activeTab !== "quote" && <div className="flex flex-wrap items-center justify-end gap-4">
            <div className="flex items-center gap-3">
              {/* Delete button */}
              <button
                type="button"
                title={isLocked ? "Không thể xóa cơ hội (chỉ đọc)" : "Xóa cơ hội"}
                aria-label={isLocked ? "Không thể xóa cơ hội (chỉ đọc)" : "Xóa cơ hội"}
                onClick={() => setConfirmDelete(true)}
                disabled={!canDelete || isLocked || isDeleting || isSubmitting || isQuoteBusy}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-red-200 text-red-600 transition-colors hover:bg-red-50 focus-visible:outline-brand-500 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>

              {grandTotal > 0 && (
                <div className="hidden sm:block border-l border-zinc-200 dark:border-zinc-800 pl-3">
                  <span className="text-[10px] text-zinc-400 block">Dự toán hợp đồng:</span>
                  <span className="text-xs font-bold text-brand-600 dark:text-brand-400 font-mono">
                    {grandTotal.toLocaleString("vi-VN")} đ
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              {/* Save changes */}
              <button
                type="submit"
                form="lead-detail-form"
                disabled={isLocked || isSubmitting || isDeleting || isQuoteBusy}
                className="flex items-center gap-2 rounded-lg bg-brand-500 hover:bg-brand-600 active:bg-brand-700 text-white font-semibold text-xs px-5 py-2 shadow-sm transition-all disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Đang lưu...</span>
                  </>
                ) : (
                  <>
                    <Save className="h-3.5 w-3.5" />
                    <span>{!canEdit ? "Chỉ xem" : isLocked ? "Đã chốt hợp đồng (Chỉ đọc)" : "Lưu"}</span>
                  </>
                )}
              </button>
            </div>
          </div>}
        </div>

        {/* Tab Navigation ghim ngay dưới Header */}
        <div className="mx-4 mt-5 flex shrink-0 overflow-x-auto whitespace-nowrap border-b border-zinc-200 sm:mx-6">
          <button
            type="button"
            onClick={() => setActiveTab("essential")}
            className={tabClassName("essential")}
          >
            <span>Thông tin cơ hội</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("tax")}
            className={tabClassName("tax")}
          >
            <span>Chuyên môn Kế toán - Thuế</span>
            {(unsavedSection === "tax" || surveyIssue?.section === "tax") && (
              <span className="ml-1 px-1.5 py-0.5 rounded text-[10px] bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 font-medium">
                Cần cập nhật
              </span>
            )}
          </button>

          <button type="button" onClick={() => setActiveTab("quote")}
            aria-pressed={activeTab === "quote"}
            className={tabClassName("quote")}>
            <span>Báo giá</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("history");
              if (lead) {
                setIsLoadingLogs(true);
                getLeadActivityLogsAction(lead.id)
                  .then((res) => {
                    if (res.success && res.data) {
                      setActivityLogs(res.data);
                    }
                  })
                  .finally(() => {
                    setIsLoadingLogs(false);
                  });
              }
            }}
            className={tabClassName("history")}
          >
            <span>Lịch sử & Hoạt động</span>
            {persistedRemovedItems.length > 0 && (
              <span className="ml-1 px-1.5 py-0.5 rounded-md text-[10px] bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 font-medium">
                {persistedRemovedItems.length} hủy
              </span>
            )}
          </button>
        </div>

        {/* Drawer Form Container */}
        <form
          ref={formRef}
          id="lead-detail-form"
          onSubmit={handleSubmit}
          className={presentation === "page" ? "flex flex-col" : "flex flex-col flex-1 overflow-hidden"}
        >
          {/* Scrollable Content Body */}
          <div className={presentation === "page" ? "space-y-6 px-4 py-5 sm:px-6" : "flex-1 overflow-y-auto px-6 py-5 space-y-6 scrollbar-thin"}>
          <fieldset disabled={isLocked} className="contents">
          {/* ==================== TAB 1: THÔNG TIN THIẾT YẾU ==================== */}
          <div className={activeTab === "essential" ? "space-y-5" : "hidden"} onChangeCapture={() => setUnsavedSection("essential")}>
            {/* Searchable Customer Combobox (Khách hàng cũ quay lại / Liên kết KH) */}
            <div className={crmCustomer ? "text-sm" : "rounded-lg border border-dashed border-zinc-200 bg-zinc-50/50 p-3.5 space-y-2.5"}>
              {/* Hidden input to submit linkedCustomerId */}
              <input type="hidden" name="linkedCustomerId" value={selectedCustomerId} />

              {!crmCustomer ? (
                <div ref={customerDropdownRef} className="relative">
                  <div className="relative">
                    <Search className="h-4 w-4 absolute left-3 top-2.5 text-zinc-400" />
                    <input
                      type="text"
                      value={customerSearchQuery}
                      onChange={(e) => {
                        setCustomerSearchQuery(e.target.value);
                        setIsCustomerDropdownOpen(true);
                      }}
                      onFocus={() => setIsCustomerDropdownOpen(true)}
                      placeholder="Tìm khách hàng cũ theo Tên, MST, Số CCCD, SĐT hoặc Mã KH (KH####)..."
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 pl-9 pr-8 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30"
                    />
                    {customerSearchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomerSearchQuery("");
                          setIsCustomerDropdownOpen(false);
                        }}
                        className="absolute right-2.5 top-2.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {isCustomerDropdownOpen && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-50 max-h-64 overflow-y-auto rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-xl scrollbar-thin">
                      {filteredCustomers.length === 0 ? (
                        <div className="p-3 text-center text-xs text-zinc-500 dark:text-zinc-400">
                          Không tìm thấy khách hàng nào khớp với &quot;{customerSearchQuery}&quot;
                        </div>
                      ) : (
                        <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                          {filteredCustomers.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => handleCustomerSelect(c.id)}
                              className="w-full text-left p-2.5 hover:bg-brand-50/60 dark:hover:bg-brand-950/40 transition-colors flex items-start justify-between gap-2"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-xs text-zinc-900 dark:text-zinc-100 truncate">
                                    {c.name}
                                  </span>
                                  <span className="text-[10px] px-1.5 py-0.5 rounded font-mono font-bold bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
                                    {c.fileCode || "Chưa có mã"}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                                  {c.taxCode ? (
                                    <span>MST: <strong className="font-mono text-zinc-700 dark:text-zinc-300">{c.taxCode}</strong></span>
                                  ) : c.identityCard ? (
                                    <span>CCCD: <strong className="font-mono text-zinc-700 dark:text-zinc-300">{c.identityCard}</strong></span>
                                  ) : (
                                    <span className="italic">Chưa có MST/CCCD</span>
                                  )}
                                  {c.contactPhone && (
                                    <span>SĐT: <span className="font-mono">{c.contactPhone}</span></span>
                                  )}
                                  {c.contactName && (
                                    <span className="truncate">LH: {c.contactName}</span>
                                  )}
                                </div>
                              </div>
                              <span className="text-[10px] text-brand-600 dark:text-brand-400 font-semibold whitespace-nowrap pt-0.5">
                                Chọn ↵
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    * Bỏ trống nếu không liên kết hồ sơ khách hàng. Khi chọn khách cũ, thông tin pháp nhân &amp; hồ sơ thuế sẽ được điền vào cơ hội.
                  </p>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <span className="text-zinc-500">Khách hàng liên kết:</span>
                  <span className="font-medium text-zinc-900">{crmCustomer.name}</span>
                  <Link href={"/customers/" + crmCustomer.id} target="_blank" rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-brand-700 hover:underline">
                    Xem hồ sơ <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                  {!isLocked && <button type="button" onClick={() => handleCustomerSelect("")}
                    className="text-xs text-zinc-500 hover:text-brand-700 hover:underline">
                    Đổi khách / Bỏ liên kết
                  </button>}
                </div>
              )}
            </div>

            {/* Phân loại khách hàng */}
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 block mb-2">
                Phân loại Khách hàng <span className="text-red-500">*</span>
              </label>
              <input type="hidden" name="customerType" value={customerType} />
              <div className="inline-flex h-10 max-w-full items-center rounded-lg border border-zinc-200 bg-zinc-100 p-1" role="group" aria-label="Phân loại khách hàng">
                <button
                  type="button"
                  onClick={() => setCustomerType(CustomerType.DOANH_NGHIEP)}
                  aria-pressed={customerType === CustomerType.DOANH_NGHIEP}
                  className={`inline-flex h-8 items-center justify-center gap-2 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
                    customerType === CustomerType.DOANH_NGHIEP
                      ? "bg-white text-brand-700 shadow-sm"
                      : "text-zinc-600 hover:bg-white/60"
                  }`}
                >
                  <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Doanh nghiệp</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCustomerType(CustomerType.HO_KINH_DOANH)}
                  aria-pressed={customerType === CustomerType.HO_KINH_DOANH}
                  className={`inline-flex h-8 items-center justify-center gap-2 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
                    customerType === CustomerType.HO_KINH_DOANH
                      ? "bg-white text-brand-700 shadow-sm"
                      : "text-zinc-600 hover:bg-white/60"
                  }`}
                >
                  <Store className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Hộ kinh doanh</span>
                </button>
              </div>
            </div>

            {/* Thông tin pháp lý & Liên hệ */}
            <div className="space-y-4">
              <div className="flex items-center gap-1.5 border-b border-zinc-100 dark:border-zinc-800 pb-2">
                <FileText className="h-4 w-4 text-brand-500" />
                <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                  Thông tin cơ bản & Hồ sơ liên hệ
                </h3>
              </div>

              {/* Pháp nhân & MST */}
              <div className="grid gap-4 sm:grid-cols-2">
                {/* Legal Name */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    {customerType === CustomerType.DOANH_NGHIEP ? "Tên pháp lý công ty" : "Tên hộ kinh doanh"}{" "}
                    <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <Building2 className="h-4 w-4 absolute left-3 top-2.5 text-zinc-400" />
                    <input
                      name="companyName"
                      type="text"
                      required
                      defaultValue={lead.companyName || ""}
                      placeholder={
                        customerType === CustomerType.DOANH_NGHIEP
                          ? "Công ty TNHH..."
                          : "Hộ kinh doanh Nguyễn Văn A..."
                      }
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent pl-9 pr-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* MST / CCCD */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                      {customerType === CustomerType.DOANH_NGHIEP ? (
                        <>
                          Mã số thuế <span className="text-red-500">*</span>
                        </>
                      ) : (
                        <>Mã số thuế / CCCD chủ hộ</>
                      )}
                    </label>
                    <button
                      type="button"
                      disabled={isLookingUpTax}
                      onClick={handleTaxLookup}
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-brand-600 dark:text-brand-400 hover:text-brand-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 ml-2"
                      title="Lấy thông tin từ Cổng thông tin Tổng cục Thuế"
                    >
                      {isLookingUpTax ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Search className="h-3 w-3" />
                      )}
                      <span>{isLookingUpTax ? "Đang tra cứu TCT..." : "Lấy thông tin từ Thuế"}</span>
                    </button>
                  </div>
                  <input
                    name="taxCode"
                    type="text"
                    required={customerType === CustomerType.DOANH_NGHIEP}
                    defaultValue={lead.taxCode || ""}
                    placeholder="10 số DN, 12 số CCCD cá nhân/HKD hoặc 13 số chi nhánh (nhập rồi bấm 'Lấy thông tin')"
                    onChange={(e) => setTaxSuggestionInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleTaxLookup();
                      }
                    }}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                  />
                  <input type="hidden" name="identityCard" value={lead.identityCard || ""} />
                </div>
                  <CustomerTaxSuggestion leadId={lead?.id} value={taxSuggestionInput} selectedId={selectedCustomerId} onSelect={(customer) => handleCustomerSelect(customer.id, customer)} />
              </div>

              {/* Đầu mối liên hệ */}
              <div className="grid gap-4 sm:grid-cols-3">
                {/* Contact Name */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Người liên hệ trao đổi
                  </label>
                  <div className="relative">
                    <User className="h-4 w-4 absolute left-3 top-2.5 text-zinc-400" />
                    <input
                      name="contactName"
                      type="text"
                      defaultValue={lead.contactName || ""}
                      placeholder="Ví dụ: Anh Nam (Kế toán nội bộ)..."
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent pl-9 pr-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                    />
                  </div>
                  <p className="text-[10px] text-zinc-400 mt-1">
                    * Người ĐDPL sẽ do Kế toán cập nhật từ GPKD.
                  </p>
                </div>

                {/* Phone */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Số điện thoại <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <Phone className="h-4 w-4 absolute left-3 top-2.5 text-zinc-400" />
                    <input
                      name="contactPhone"
                      type="tel"
                      required
                      defaultValue={lead.contactPhone || ""}
                      placeholder="0912345678"
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent pl-9 pr-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Email */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Email liên hệ
                  </label>
                  <div className="relative">
                    <Mail className="h-4 w-4 absolute left-3 top-2.5 text-zinc-400" />
                    <input
                      name="contactEmail"
                      type="email"
                      defaultValue={lead.contactEmail || ""}
                      placeholder="contact@company.com"
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent pl-9 pr-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Trụ sở & Nguồn */}
              <div className="grid gap-4 sm:grid-cols-3">
                {/* Headquarters Address */}
                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Địa chỉ trụ sở / HKD
                  </label>
                  <div className="relative">
                    <MapPin className="h-4 w-4 absolute left-3 top-2.5 text-zinc-400" />
                    <input
                      name="address"
                      type="text"
                      defaultValue={lead.address || ""}
                      placeholder="Số nhà, tên đường, quận/huyện..."
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent pl-9 pr-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Source */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Nguồn cơ hội
                  </label>
                  <select
                    name="source"
                    defaultValue={lead.source || "Truyền thống"}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                  >
                    <option value="Website Lead">Website Lead</option>
                    <option value="Giới thiệu (Referral)">Giới thiệu (Referral)</option>
                    <option value="Sự kiện Doanh nghiệp">Sự kiện Doanh nghiệp</option>
                    <option value="Cold Call">Cold Call</option>
                    <option value="Truyền thống">Khác / Truyền thống</option>
                  </select>
                </div>
              </div>

              {/* Người phụ trách (Toàn công ty) */}
              <div>
                {/* Searchable Combobox Chọn Người Phụ Trách (Toàn công ty) */}
                <div ref={assigneeDropdownRef} className="relative">
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Người phụ trách (Toàn công ty) <span className="text-red-500">*</span>
                  </label>
                  <input type="hidden" name="assigneeId" value={selectedAssigneeId} />

                  {/* Trigger Button */}
                  <button
                    type="button"
                    onClick={() => setIsAssigneeDropdownOpen(!isAssigneeDropdownOpen)}
                    className="w-full flex items-center justify-between rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-left text-sm text-zinc-900 dark:text-zinc-100 hover:border-brand-500 focus:outline-none transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-100 dark:bg-brand-900/60 text-brand-700 dark:text-brand-300 text-xs font-bold shrink-0">
                        {currentAssignee?.name ? currentAssignee.name.charAt(0).toUpperCase() : "U"}
                      </div>
                      <div className="min-w-0 truncate">
                        <span className="font-medium text-xs text-zinc-900 dark:text-zinc-100">
                          {currentAssignee?.name || "Chưa chỉ định"}
                        </span>
                        <span className="text-[10px] ml-1.5 px-1.5 py-0.2 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 font-mono">
                          {currentAssignee?.role || "STAFF"}
                        </span>
                      </div>
                    </div>
                    <ChevronDown className={`h-4 w-4 text-zinc-400 transition-transform ${isAssigneeDropdownOpen ? "rotate-180" : ""}`} />
                  </button>

                  {/* Dropdown Popover */}
                  {isAssigneeDropdownOpen && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-50 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                      <div className="p-2 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50">
                        <div className="relative">
                          <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-zinc-400" />
                          <input
                            type="text"
                            autoFocus
                            value={assigneeSearchQuery}
                            onChange={(e) => setAssigneeSearchQuery(e.target.value)}
                            placeholder="Tìm theo tên, email, role, phòng ban..."
                            className="w-full rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 pl-8 pr-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-brand-500"
                          />
                        </div>
                      </div>

                      <div className="max-h-56 overflow-y-auto divide-y divide-zinc-50 dark:divide-zinc-800/60 p-1 scrollbar-thin">
                        {filteredAssignees.length === 0 ? (
                          <div className="p-3 text-center text-xs text-zinc-500 dark:text-zinc-400">
                            Không tìm thấy nhân sự phù hợp
                          </div>
                        ) : (
                          filteredAssignees.map((u) => {
                            const isSelected = u.id === selectedAssigneeId;
                            return (
                              <button
                                key={u.id}
                                type="button"
                                onClick={() => {
                                  setSelectedAssigneeId(u.id);
                                  setIsAssigneeDropdownOpen(false);
                                  setAssigneeSearchQuery("");
                                }}
                                className={`w-full flex items-center justify-between p-2 rounded-lg text-left text-xs transition-colors ${
                                  isSelected
                                    ? "bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 font-semibold"
                                    : "hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200"
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-200 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-300 text-[10px] font-bold shrink-0">
                                    {u.name.charAt(0).toUpperCase()}
                                  </div>
                                  <div className="min-w-0 truncate">
                                    <div className="flex items-center gap-1.5">
                                      <span className="truncate">{u.name}</span>
                                      <span className="text-[9px] px-1.5 py-0.2 rounded font-mono bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
                                        {u.role}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2 text-[10px] text-zinc-400 dark:text-zinc-500 mt-0.5 truncate">
                                      {u.departmentName && <span>PB: {u.departmentName}</span>}
                                      {u.email && <span className="truncate">{u.email}</span>}
                                    </div>
                                  </div>
                                </div>
                                {isSelected && (
                                  <UserCheck className="h-4 w-4 text-brand-600 dark:text-brand-400 shrink-0 ml-2" />
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* ==================== TIÊU ĐỀ CƠ HỘI & GHI CHÚ TƯ VẤN (DƯỚI GIỎ HÀNG) ==================== */}
              <div className="pt-3 space-y-4 border-t border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center gap-1.5">
                  <FileText className="h-4 w-4 text-brand-500" />
                  <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                    Tiêu đề cơ hội &amp; Ghi chú tư vấn
                  </h3>
                </div>

                {/* Title */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block">
                      Tên cơ hội / Nhu cầu dịch vụ <span className="text-red-500">*</span>
                    </label>
                    {quoteItems.some((it) => it.status !== "REMOVED") && (
                      <button
                        type="button"
                        onClick={() => {
                          const generated = formatServicesTitle(quoteItems, selectedCust?.name || lead?.companyName);
                          if (generated) {
                            setTitle(generated);
                            setIsTitleManualEdited(false);
                            toast.info("Đã cập nhật tên cơ hội theo dịch vụ");
                          }
                        }}
                        className="flex items-center gap-1 text-[11px] font-medium text-brand-600 dark:text-brand-400 hover:underline"
                        title="Tự động đặt lại tên theo danh sách dịch vụ đã chọn"
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>Tạo lại tên theo dịch vụ</span>
                      </button>
                    )}
                  </div>
                  <input
                    name="title"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      setIsTitleManualEdited(true);
                    }}
                    placeholder="Ví dụ: Dịch vụ Kế toán trọn gói 2026..."
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30"
                  />
                  <p className="text-[10px] text-zinc-400 mt-1">
                    Bạn có thể chỉnh sửa tên cơ hội hoặc tạo lại tên theo các dịch vụ trong tab Báo giá.
                  </p>
                </div>

                {/* Note */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Ghi chú tư vấn ban đầu
                  </label>
                  <textarea
                    name="note"
                    rows={2}
                    defaultValue={lead.note || ""}
                    placeholder="Nhu cầu chi tiết hoặc các lưu ý tư vấn bán hàng..."
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none resize-none"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* ==================== TAB 2: THÔNG TIN CHUYÊN MÔN KẾ TOÁN - THUẾ ==================== */}
          <div className={activeTab === "tax" ? "space-y-5" : "hidden"} onChangeCapture={() => setUnsavedSection("tax")}>
            {/* Dynamic Banner based on Service Mix and Customer Inheritance */}
            {serviceMix.isAllOneOff && (
              <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 text-amber-800 dark:text-amber-300">
                <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-amber-500" />
                <div className="text-xs leading-relaxed">
                  <p className="font-semibold mb-0.5">Gói dịch vụ sự vụ / Vụ việc chuyên sâu</p>
                  <p className="opacity-90">
                    Hệ thống tự động đặt kỳ kê khai là <strong>Không áp dụng</strong>. Kỳ bắt đầu và số chứng từ định kỳ được miễn trừ. Vui lòng tập trung mô tả rõ tại ô <strong>&quot;Căn cứ &amp; Phạm vi thực hiện sự vụ&quot;</strong> bên dưới (quyết định kiểm tra, niên độ thanh tra, hồ sơ thuế tồn đọng...).
                  </p>
                </div>
              </div>
            )}

            {selectedCust && (
              <div className="flex items-center gap-2 p-2.5 rounded-lg bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/30 text-emerald-800 dark:text-emerald-300 text-xs">
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  <strong>Hồ sơ kế thừa từ Khách hàng cũ:</strong> Thông tin thuế, phần mềm hóa đơn/kế toán đã được nạp tự động. Bạn có thể kiểm tra và cập nhật nếu có biến động.
                </span>
              </div>
            )}

            {/* Khối 2.1: Quy mô & Căn cứ định giá dịch vụ (CORE PRICING) */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="col-span-full flex items-center gap-1.5 border-b border-zinc-100 dark:border-zinc-800 pb-2">
                <Briefcase className="h-4 w-4 text-brand-500" />
                <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                  Quy mô &amp; Căn cứ định giá dịch vụ
                </h3>
              </div>

                {/* Business Field */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Ngành nghề kinh doanh chính <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <Briefcase className="h-4 w-4 absolute left-3 top-2.5 text-zinc-400" />
                    <input
                      name="businessField"
                      type="text"
                      defaultValue={lead.businessField || ""}
                      placeholder="Bán buôn, Dịch vụ..."
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent pl-9 pr-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Estimated Documents */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    {serviceMix.isAllOneOff
                      ? "Quy mô chứng từ vụ việc"
                      : serviceMix.isAllYearly
                      ? "Chứng từ cả năm tài chính"
                      : "Số chứng từ ước tính/tháng"}{" "}
                    {!serviceMix.isAllOneOff && taxPeriod !== "KHONG_AP_DUNG" && <span className="text-red-500">*</span>}
                    <span className="text-[10px] font-normal text-zinc-400 dark:text-zinc-500 ml-1">
                      {serviceMix.isAllOneOff ? "Tùy chọn" : null}
                    </span>
                  </label>
                  <div className="relative">
                    <FileSpreadsheet className="h-4 w-4 absolute left-3 top-2.5 text-zinc-400" />
                    <input
                      name="estimatedDocuments"
                      type="number"
                      min="0"
                      defaultValue={lead.estimatedDocuments ?? ""}
                      placeholder={serviceMix.isAllOneOff ? "50" : "30"}
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent pl-9 pr-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                    />
                  </div>
                </div>
              {/* Annual Revenue Range */}
              <div className="col-span-full">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                  Quy mô doanh thu năm ước tính <span className="text-red-500">*</span>
                </label>
                <select
                  name="annualRevenueRange"
                  value={annualRevenueRange}
                  onChange={(e) => {
                    const val = e.target.value;
                    setAnnualRevenueRange(val);
                    if (val === "ABOVE_50B" && taxPeriod === "QUY") {
                      setTaxPeriod("THANG");
                      toast.info("Doanh thu năm > 50 tỷ bắt buộc kê khai thuế GTGT theo Tháng (Nghị định 126/2020/NĐ-CP). Hệ thống đã tự động chuyển kỳ thuế.");
                    }
                  }}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none font-medium"
                >
                  <option value="CHUA_RO">Chưa xác định / Khách chưa cung cấp (Mặc định)</option>
                  <option value="ZERO_NEW">Chưa phát sinh / Mới thành lập (0 VNĐ)</option>
                  <option value="BELOW_3B">Dưới 3 tỷ VNĐ (DN siêu nhỏ)</option>
                  <option value="FROM_3B_TO_10B">Từ 3 tỷ - 10 tỷ VNĐ (DN nhỏ - Phổ biến)</option>
                  <option value="BELOW_10B">Dưới 10 tỷ VNĐ (Chuẩn cũ)</option>
                  <option value="FROM_10B_TO_50B">Từ 10 tỷ - 50 tỷ VNĐ (DN vừa - Khai thuế Quý)</option>
                  <option value="ABOVE_50B">Trên 50 tỷ VNĐ (Bắt buộc kê khai thuế Tháng - NĐ 126/2020)</option>
                </select>
              </div>

              {/* Hai yếu tố phát sinh phụ phí & độ phức tạp kế toán */}
                {/* Import / Export */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Có hoạt động Xuất Nhập Khẩu không?
                  </label>
                  <select
                    name="hasImportExport"
                    value={hasImportExport}
                    onChange={(e) => setHasImportExport(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                  >
                    <option value="CHUA_RO">Chưa rõ / Cần khảo sát thêm (Mặc định)</option>
                    <option value="false">Không phát sinh XNK</option>
                    <option value="true">Có phát sinh XNK (Phụ thu 500k - 1tr)</option>
                  </select>
                  <p className="text-[10px] text-zinc-400 mt-1">
                    * Kế toán rà soát tờ khai hải quan, tỷ giá &amp; thuế nhập khẩu.
                  </p>
                </div>

                {/* Branches / POS */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Có Chi nhánh / Hóa đơn Máy tính tiền POS không?
                  </label>
                  <select
                    name="hasBranchesOrPos"
                    value={hasBranchesOrPos}
                    onChange={(e) => setHasBranchesOrPos(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                  >
                    <option value="CHUA_RO">Chưa rõ / Cần kiểm tra (Mặc định)</option>
                    <option value="false">Không (Chỉ có 1 trụ sở chính)</option>
                    <option value="true">Có Chi nhánh / Máy tính tiền POS</option>
                  </select>
                  <p className="text-[10px] text-zinc-400 mt-1">
                    * Cần phân bổ nghĩa vụ thuế vãng lai hoặc xử lý lượng lớn HĐĐT bán lẻ (Thông tư 80/2021).
                  </p>
                </div>
              {/* Khối khảo sát Nhân sự & BHXH (Đặt cạnh nhau, đồng bộ 2 chiều tức thì) */}
                {/* Has Payroll & BHXH */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Doanh nghiệp có phát sinh lao động đóng BHXH không?
                  </label>
                  <select
                    name="hasPayrollBhxh"
                    value={hasPayrollBhxh}
                    onChange={(e) => handlePayrollBhxhChange(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                  >
                    <option value="CHUA_RO">Chưa rõ / Chưa chốt nhân sự (Mặc định)</option>
                    <option value="false">Không (Chưa có lao động đóng BHXH)</option>
                    <option value="true">Có (Có lao động tham gia BHXH)</option>
                  </select>
                  <p className="text-[10px] text-zinc-400 mt-1">
                    Chỉ phục vụ hạch toán chi phí lương &amp; thuế TNCN.
                  </p>
                </div>

                {/* Employee Count */}
                <div onClick={handleEmployeeCountContainerClick}>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Số lượng lao động {hasPayrollBhxh === "true" ? (
                      <span className="text-red-500">* (Bắt buộc khi có BHXH)</span>
                    ) : (
                      <span className="text-zinc-400 font-normal text-[11px] ml-1">(Bật BHXH để nhập)</span>
                    )}
                  </label>
                  <div className="relative">
                    <Users className="h-4 w-4 absolute left-3 top-2.5 text-zinc-400" />
                    <input
                      ref={employeeCountInputRef}
                      name="employeeCount"
                      type="number"
                      min={hasPayrollBhxh === "true" ? "1" : "0"}
                      required={hasPayrollBhxh === "true"}
                      disabled={hasPayrollBhxh !== "true"}
                      value={employeeCount}
                      onChange={(e) => handleEmployeeCountChange(e.target.value)}
                      placeholder={hasPayrollBhxh === "true" ? "Nhập số lao động (>= 1)" : "Bật BHXH để nhập số lao động"}
                      className={`w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent pl-9 pr-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none ${
                        hasPayrollBhxh !== "true" ? "opacity-60 cursor-pointer bg-zinc-50 dark:bg-zinc-800/40" : ""
                      }`}
                    />
                  </div>
                </div>
            </div>

            {/* Khối 2.2: Hạ tầng Kê khai & Chế độ thuế (Phục vụ Hợp đồng & Bàn giao) */}
            <div className="space-y-4">
              <div className="flex items-center gap-1.5 border-b border-zinc-100 dark:border-zinc-800 pb-2">
                <Receipt className="h-4 w-4 text-brand-500" />
                <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                  Hạ tầng Kê khai &amp; Chế độ thuế
                </h3>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {/* Tax Agent */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Cơ quan thuế quản lý
                  </label>
                  <input
                    name="taxAgent"
                    type="text"
                    defaultValue={lead.taxAgent || ""}
                    placeholder="Ví dụ: Chi cục Thuế Quận 1..."
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                  />
                </div>

                {/* Ngày thành lập (ĐKKD) */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Ngày thành lập (ĐKKD)
                  </label>
                  <DateField
                    name="establishedAt"
                    value={establishedAt}
                    onChange={(iso) => setEstablishedAt(iso)}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {/* Accounting Software */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Phần mềm kế toán đang dùng
                  </label>
                  <input
                    name="accountingSoft"
                    type="text"
                    defaultValue={lead.accountingSoft || ""}
                    placeholder="MISA, FAST, Bravo, Excel..."
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                  />
                </div>

                {/* Invoice Software */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Phần mềm hóa đơn điện tử
                  </label>
                  <input
                    name="invoiceSoft"
                    type="text"
                    defaultValue={lead.invoiceSoft || ""}
                    placeholder="MISA meInvoice, VNPT, Viettel..."
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {/* VAT Method */}
                <fieldset className="col-span-full grid gap-3 rounded-lg border border-brand-200 p-3" disabled={isLocked}>
                  <legend className="px-1 text-sm font-medium">Người đại diện theo pháp luật</legend>
                  <label className="grid gap-1 text-sm">
                    Họ và tên trên giấy đăng ký
                    <input className="rounded border border-brand-200 px-3 py-2" maxLength={255}
                      value={representative?.name ?? lead.legalRepName ?? ""}
                      onChange={(event) => setLegalRep({ leadId: lead.id, name: event.target.value, title: representative?.title ?? lead.legalRepTitle ?? "" })} />
                  </label>
                </fieldset>
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Phương pháp tính thuế GTGT
                  </label>
                  <select
                    name="vatMethod"
                    defaultValue={lead.vatMethod || "CHUA_RO"}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                  >
                    <option value="CHUA_RO">Chưa rõ / Cần tư vấn thêm (Mặc định)</option>
                    <option value="KHAU_TRU">Khấu trừ thuế GTGT đầu vào</option>
                    <option value="TRUC_TIEP">Trực tiếp trên GTGT (Doanh thu x Tỷ lệ %)</option>
                  </select>
                </div>

                {/* Prior Accounting Status */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Tình trạng sổ sách hiện tại
                  </label>
                  <select
                    name="priorAccountingStatus"
                    defaultValue={lead.priorAccountingStatus || "Chưa rõ tình trạng"}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                  >
                    <option value="Chưa rõ tình trạng">Chưa rõ / Cần kế toán rà soát hiện trạng (Mặc định)</option>
                    <option value="Mới thành lập">Mới thành lập (Chưa phát sinh)</option>
                    <option value="Đang tự làm">Đang tự làm (Cần rà soát lại)</option>
                    <option value="Đang thuê đơn vị khác">Đang thuê đơn vị khác (Bàn giao tiếp)</option>
                    <option value="Đang tồn đọng hồ sơ thuế">Đang tồn đọng hồ sơ thuế (Cần gỡ phạt)</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {/* Tax Period */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Kỳ kê khai thuế dự kiến <span className="text-red-500">*</span>
                  </label>
                  {serviceMix.isAllOneOff ? (
                    <div>
                      <div className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900/80 px-3 py-2 text-sm text-zinc-500 dark:text-zinc-400 flex items-center justify-between">
                        <span>Không áp dụng (Sự vụ)</span>
                        <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded-md">
                          Tự động
                        </span>
                      </div>
                      <input type="hidden" name="taxPeriod" value="KHONG_AP_DUNG" />
                    </div>
                  ) : (
                    <select
                      name="taxPeriod"
                      value={taxPeriod}
                      onChange={(e) => setTaxPeriod(e.target.value)}
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                    >
                      <option value="QUY">Kê khai theo Quý</option>
                      <option value="THANG">Kê khai theo Tháng</option>
                      <option value="KHONG_AP_DUNG">Không áp dụng (Dịch vụ vụ việc/sự vụ)</option>
                    </select>
                  )}
                </div>

                {/* First Tax Period */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    {serviceMix.isAllOneOff
                      ? "Kỳ bắt đầu phục vụ"
                      : serviceMix.isAllYearly
                      ? "Năm tài chính thực hiện"
                      : "Kỳ bắt đầu phục vụ"}{" "}
                    {!serviceMix.isAllOneOff && taxPeriod !== "KHONG_AP_DUNG" && <span className="text-red-500">*</span>}
                    <span className="text-[10px] font-normal text-zinc-400 dark:text-zinc-500 ml-1">
                      {serviceMix.isAllOneOff ? "Không áp dụng" : null}
                    </span>
                  </label>
                  {serviceMix.isAllOneOff ? (
                    <div>
                      <div className="w-full rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/20 px-3 py-2 text-xs text-zinc-400 italic">
                        Không áp dụng cho dịch vụ sự vụ
                      </div>
                      <input type="hidden" name="firstTaxPeriod" value="" />
                    </div>
                  ) : (
                    <PeriodPicker
                      key={taxPeriod + (selectedCustomerId || "")}
                      taxPeriod={taxPeriod}
                      defaultValue={selectedCust?.firstTaxPeriod || lead.firstTaxPeriod}
                      disabled={taxPeriod === "KHONG_AP_DUNG" || isLocked}
                    />
                  )}
                </div>
              </div>

              {/* Prior Tax Obligation */}
              <div>
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                  {serviceMix.isAllOneOff
                    ? "Căn cứ & Phạm vi thực hiện sự vụ (Ưu tiên) *"
                    : "Nghĩa vụ thuế tồn đọng / Vướng mắc cần xử lý (nếu có)"}
                </label>
                <textarea
                  name="priorTaxObligation"
                  rows={serviceMix.isAllOneOff ? 3 : 2}
                  defaultValue={lead.priorTaxObligation || ""}
                  placeholder={
                    serviceMix.isAllOneOff
                      ? "Ví dụ: Quyết định kiểm tra thuế số 123/QĐ-CCT, niên độ thanh tra 2021-2023, số thuế đề nghị hoàn hoặc phạm vi giải thể..."
                      : "Mô tả các kỳ báo cáo thuế bị thiếu, thông báo phạt chậm nộp hoặc sai lệch số liệu cần hoàn thiện sổ sách..."
                  }
                  className={`w-full rounded-lg border bg-transparent px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none resize-none ${
                    serviceMix.isAllOneOff
                      ? "border-amber-300 dark:border-amber-700/80 ring-1 ring-amber-500/20"
                      : "border-zinc-300 dark:border-zinc-700"
                  }`}
                />
              </div>

              {/* Custom Fields */}
              {customFieldDefinitions.length > 0 && (
                <div className="pt-2">
                  <CustomFieldsFormSection
                    definitions={customFieldDefinitions}
                    values={customFieldValues}
                    onChange={(key, val) => setCustomFieldValues((prev) => ({ ...prev, [key]: val }))}
                  />
                </div>
              )}
            </div>
          </div>

          {/* ==================== TAB 3: LỊCH SỬ & HOẠT ĐỘNG ==================== */}
          <div className={activeTab === "history" ? "space-y-5" : "hidden"}>
            {/* Quote Item Revision Audit */}
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-2">
                <div className="flex items-center gap-1.5">
                  <RotateCcw className="h-4 w-4 text-brand-500" />
                  <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                    Truy vết Biến động Dòng Báo giá ({persistedRemovedItems.length} dòng đã loại bỏ trong CSDL)
                  </h3>
                </div>
              </div>

              {persistedRemovedItems.length === 0 ? (
                <div className="flex items-center gap-2 p-3 rounded-lg border border-emerald-500 dark:border-emerald-950/50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300 text-xs">
                  <span>Chưa có dòng dịch vụ nào bị loại bỏ trong các lần lưu trước.</span>
                </div>
              ) : (
                <div className="space-y-2">
                  {persistedRemovedItems.map((item, idx) => {
                    const isRestoredInDraft = quoteItems.some(
                      (it) => (it.id === item.id || it.serviceName === item.serviceName) && it.status === "ACTIVE"
                    );

                    return (
                      <div
                        key={item.id || idx}
                        className="flex items-center justify-between p-3 rounded-lg border border-red-200 dark:border-red-900/40 bg-red-50/40 dark:bg-red-950/20 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-zinc-900 dark:text-zinc-100 line-through opacity-75">
                              {item.serviceName}
                            </span>
                            <span className="px-1.5 py-0.2 rounded text-[10px] bg-red-100 dark:bg-red-900/60 text-red-700 dark:text-red-300 font-medium">
                              Đã hủy (Đã lưu)
                            </span>
                            <span className="text-zinc-500">
                              ({Number(item.amount).toLocaleString("vi-VN")} đ)
                            </span>
                            {isRestoredInDraft && (
                              <span className="px-1.5 py-0.2 rounded text-[10px] bg-brand-100 dark:bg-brand-900/60 text-brand-700 dark:text-brand-300 font-semibold">
                                Đang chọn lại (Chờ bấm Lưu)
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-zinc-600 dark:text-zinc-400">
                            <span className="font-medium text-red-600 dark:text-red-400">Lý do: </span>
                            {item.cancelReason || "Không ghi rõ"}
                            {item.cancelledAt && (
                              <span className="text-zinc-400 ml-2">
                                • Lúc {formatDateTime(item.cancelledAt)}
                              </span>
                            )}
                          </div>
                        </div>

                        {!isRestoredInDraft && (
                          <button
                            type="button"
                            onClick={() => handleRestoreItemFromHistory(item.id)}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-brand-200 dark:border-brand-800 bg-white dark:bg-zinc-900 text-brand-600 dark:text-brand-400 hover:bg-brand-50 dark:hover:bg-brand-950/30 text-xs font-semibold transition-all cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Lấy lại dòng</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Audit Log Timeline */}
            <div className="space-y-3">
              <div className="flex items-center gap-1.5 border-b border-zinc-100 dark:border-zinc-800 pb-2">
                <Clock className="h-4 w-4 text-brand-500" />
                <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                  Nhật ký thao tác
                </h3>
              </div>

              {isLoadingLogs ? (
                <div className="py-8 text-center text-xs text-zinc-400">
                  Đang tải nhật ký lịch sử...
                </div>
              ) : activityLogs.length === 0 ? (
                <p className="text-xs text-zinc-400 py-3 italic">Chưa ghi nhận hoạt động nào trên cơ hội này.</p>
              ) : (
                <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                  {activityLogs.map((log) => (
                    <div
                      key={log.id}
                      className="flex items-start gap-2.5 p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800/80 bg-zinc-50/50 dark:bg-zinc-900/30 text-xs"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {log.user?.name || "Hệ thống"}
                          </span>
                          <span className="text-[10px] text-zinc-400">{formatDateTime(log.createdAt)}</span>
                        </div>
                        <p className="text-zinc-600 dark:text-zinc-300 mt-0.5 leading-relaxed">
                          {log.actionLabel}
                          {log.displaySummary !== log.actionLabel && <span className="block text-xs">{log.displaySummary}</span>}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>



          {/* Hidden inputs */}
          <input type="hidden" name="customFields" value={JSON.stringify(customFieldValues)} />
          </fieldset>
          <div id="lead-quote-panel" hidden={activeTab !== "quote"}>
            <LeadQuoteTab key={lead.id + ":" + lead.status} lead={lead} catalog={catalog}
              items={quoteItems} onItemsChange={setQuoteItems}
              vatPercent={vatPercent} onVatChange={setVatPercent}
              discountPercent={discountPercent} onDiscountChange={setDiscountPercent}
              paymentTerms={paymentTerms} onPaymentTermsChange={setPaymentTerms}
              canQuote={canQuote} disabled={isSubmitting || isDeleting}
              unsavedSection={unsavedSection} onOpenPrerequisites={setActiveTab}
              onBusyChange={setIsQuoteBusy} onSaved={async () => {
                try {
                  const result = await getLeadForQuoteAction(lead.id);
                  if (result.success && result.data) {
                    setQuoteItems(result.data.items.map((item) => ({
                      ...item, serviceCatalogId: item.serviceCatalogId ?? undefined,
                      note: item.note ?? undefined,
                      cancelledAt: item.cancelledAt?.toISOString() ?? null,
                    })));
                    setPaymentTerms(result.data.paymentTerms);
                    setVatPercent(result.data.vatPercent);
                    setDiscountPercent(result.data.discountPercent);
                    const inferred = inferTaxPeriodFromQuoteItems(result.data.items, catalog);
                    if (inferred) setTaxPeriod(inferred);
                  } else {
                    toast.error("Chưa tải lại được báo giá. Hãy tải lại trang để xem dữ liệu mới nhất.");
                  }
                } catch {
                  toast.error("Chưa tải lại được báo giá. Hãy kiểm tra kết nối và tải lại trang.");
                } finally {
                  onSuccess();
                }
              }} />
          </div>
          </div>

        </form>
    </LeadDetailFrame>
  );
}
