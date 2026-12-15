"use client";

import { confirmServiceWarning, withServiceConfirmation } from "../lib/confirm-service-warning";

import { useState, useEffect, useRef, useMemo } from "react";
import {
  X,
  Plus,
  Sparkles,
  Building2,
  User,
  Phone,
  Mail,
  Store,
  MapPin,
  Calculator,
  Users,
  Search,
  Check,
  ChevronDown,
  UserCheck,
  Loader2,
  RotateCcw,
} from "lucide-react";
import { createLeadAction, getCustomersDropdownAction, lookupTaxPayerAction } from "../actions";
import { CustomerTaxSuggestion } from "./CustomerTaxSuggestion";
import { toast } from "sonner";
import { CustomFieldDefinitionDto } from "@/lib/custom-fields/types";
import { CustomFieldsFormSection } from "@/components/custom-fields/CustomFieldsFormSection";
import { QuoteItemsFormSection, QuoteItem, ServiceCatalogItem } from "./QuoteItemsFormSection";
import { CustomerType } from "@prisma/client";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

interface CustomerDropdownItem {
  id: string;
  fileCode: string | null;
  name: string;
  taxCode: string | null;
  identityCard: string | null;
  legalRepName?: string | null;
  legalRepTitle?: string | null;
  customerType: string;
  address: string | null;
  businessField: string | null;
  vatMethod: string | null;
  taxPeriod: string | null;
  firstTaxPeriod: string | null;
  accountingSoft: string | null;
  invoiceSoft: string | null;
  estimatedDocuments: number | null;
  employeeCount: number | null;
  hasPayrollBhxh: boolean;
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
}

export function CreateLeadModal({
  isOpen,
  onClose,
  assignees,
  currentUser,
  customFieldDefinitions = [],
  catalog = [],
  onSuccess,
}: {
  isOpen: boolean;
  onClose: () => void;
  assignees: {
    id: string;
    name: string;
    role: string;
    departmentName?: string | null;
    email?: string | null;
  }[];
  currentUser?: { id: string; role: string; name?: string | null };
  customFieldDefinitions?: CustomFieldDefinitionDto[];
  catalog?: ServiceCatalogItem[];
  onSuccess: () => void;
}) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, any>>({});
  const [quoteItems, setQuoteItems] = useState<QuoteItem[]>([]);
  const [companyName, setCompanyName] = useState("");
  const [title, setTitle] = useState("");
  const [isTitleManualEdited, setIsTitleManualEdited] = useState(false);
  const [discountPercent, setDiscountPercent] = useState(0);
  const [vatPercent, setVatPercent] = useState(10);
  const [customerType, setCustomerType] = useState<CustomerType>(CustomerType.DOANH_NGHIEP);
  const [isLookingUpTax, setIsLookingUpTax] = useState(false);

  const companyNameInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // Searchable Combobox Assignee State
  const defaultAssigneeId = useMemo(() => {
    if (currentUser?.id && assignees.some((u) => u.id === currentUser.id)) {
      return currentUser.id;
    }
    return assignees[0]?.id || "";
  }, [currentUser, assignees]);

  const [manualAssigneeId, setManualAssigneeId] = useState<string | null>(null);
  const selectedAssigneeId = manualAssigneeId !== null ? manualAssigneeId : defaultAssigneeId;
  const setSelectedAssigneeId = (id: string) => setManualAssigneeId(id);

  const [isAssigneeDropdownOpen, setIsAssigneeDropdownOpen] = useState(false);
  const [assigneeSearchQuery, setAssigneeSearchQuery] = useState("");
  const assigneeDropdownRef = useRef<HTMLDivElement>(null);

  // Click outside cho Assignee Dropdown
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

  // Danh sách dòng dịch vụ đang hoạt động
  const activeQuoteItems = useMemo(() => {
    return quoteItems.filter((it) => it.status !== "REMOVED" && it.serviceName.trim());
  }, [quoteItems]);

  // Helper hàm sinh tên cơ hội theo danh mục dịch vụ chọn
  const formatServicesTitle = (items: QuoteItem[]) => {
    const activeItems = items.filter((it) => it.status !== "REMOVED" && it.serviceName.trim());
    if (activeItems.length === 0) return "";
    if (activeItems.length === 1) return activeItems[0].serviceName;
    if (activeItems.length === 2) {
      const combined = `${activeItems[0].serviceName} & ${activeItems[1].serviceName}`;
      return combined.length <= 55 ? combined : `${activeItems[0].serviceName} (+1 dịch vụ khác)`;
    }
    return `${activeItems[0].serviceName} (+${activeItems.length - 1} dịch vụ khác)`;
  };

  // Hàm ghép tên tự động theo dịch vụ và công ty
  const autoGenerateTitle = (items: QuoteItem[], compName: string) => {
    const serviceTitle = formatServicesTitle(items);
    const cleanComp = compName.trim();
    if (serviceTitle && cleanComp) {
      return `${serviceTitle} - ${cleanComp}`;
    }
    if (serviceTitle) return serviceTitle;
    if (cleanComp) return `Nhu cầu dịch vụ - ${cleanComp}`;
    return "";
  };

  const handleQuoteItemsChange = (newItems: QuoteItem[]) => {
    setQuoteItems(newItems);
    if (!isTitleManualEdited) {
      const generated = autoGenerateTitle(newItems, companyName);
      if (generated) {
        setTitle(generated);
      }
    }
  };

  const handleCompanyNameChange = (val: string) => {
    setCompanyName(val);
    if (!isTitleManualEdited) {
      const generated = autoGenerateTitle(quoteItems, val);
      if (generated) {
        setTitle(generated);
      }
    }
  };

  const [customers, setCustomers] = useState<CustomerDropdownItem[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [customerSearchQuery, setCustomerSearchQuery] = useState("");
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);
  const customerDropdownRef = useRef<HTMLDivElement>(null);

  const handleClose = () => {
    setTitle("");
    setCompanyName("");
    setIsTitleManualEdited(false);
    setQuoteItems([]);
    setSelectedCustomerId("");
    setCustomerSearchQuery("");
    setIsCustomerDropdownOpen(false);
    setDiscountPercent(0);
    setVatPercent(10);
    setCustomerType(CustomerType.DOANH_NGHIEP);
    setManualAssigneeId(null);
    onClose();
  };

  const handleResetForm = () => {
    const form = formRef.current;
    if (form) {
      form.reset();
      const setVal = (name: string, v: string) => {
        const el = form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | null;
        if (el) el.value = v;
      };
      setVal("taxCode", "");
      setVal("companyName", "");
      setVal("contactName", "");
      setVal("contactPhone", "");
      setVal("contactEmail", "");
      setVal("address", "");
      setVal("title", "");
      setVal("note", "");
    }
    setTitle("");
    setCompanyName("");
    setIsTitleManualEdited(false);
    setQuoteItems([]);
    setSelectedCustomerId("");
    setCustomerSearchQuery("");
    setIsCustomerDropdownOpen(false);
    setDiscountPercent(0);
    setVatPercent(10);
    setCustomerType(CustomerType.DOANH_NGHIEP);
    setManualAssigneeId(null);
    setTimeout(() => {
      companyNameInputRef.current?.focus();
    }, 50);
    toast.info("Đã làm mới form tiếp nhận cơ hội");
  };

  useEffect(() => {
    if (!isOpen) return;

    getCustomersDropdownAction().then((res) => {
      if (res.success && res.data) {
        setCustomers(res.data as unknown as CustomerDropdownItem[]);
      }
    });

    // Tự động focus vào ô Tên pháp lý công ty khi mở Drawer
    const timer = setTimeout(() => {
      companyNameInputRef.current?.focus();
    }, 150);
    return () => clearTimeout(timer);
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

  const handleCustomerSelect = (customerId: string, suggestion?: CustomerDropdownItem) => {
    setSelectedCustomerId(customerId);
    setCustomerSearchQuery("");
    setIsCustomerDropdownOpen(false);

    const form = formRef.current;
    if (!form) return;

    if (!customerId) {
      // Reset form inputs
      setCompanyName("");
      if (form.companyName) form.companyName.value = "";
      if (form.taxCode) form.taxCode.value = "";
      if (form.identityCard) form.identityCard.value = "";
      if (form.contactName) form.contactName.value = "";
      if (form.legalRepName) form.legalRepName.value = "";
      if (form.legalRepTitle) form.legalRepTitle.value = "";
      if (form.contactPhone) form.contactPhone.value = "";
      if (form.contactEmail) form.contactEmail.value = "";
      if (form.address) form.address.value = "";

      // Reset states
      setCustomerType(CustomerType.DOANH_NGHIEP);
      if (!isTitleManualEdited) {
        setTitle(formatServicesTitle(quoteItems));
      }
      return;
    }

    const cust = suggestion ?? customers.find((c) => c.id === customerId);
    if (!cust) return;

    // 1. Phân loại & Pháp lý cơ bản
    if (cust.customerType) {
      setCustomerType(cust.customerType as CustomerType);
    }
    const cName = cust.name || "";
    setCompanyName(cName);
    if (form.companyName) form.companyName.value = cName;
    if (form.taxCode) form.taxCode.value = cust.taxCode || cust.identityCard || "";
    if (form.identityCard) form.identityCard.value = cust.identityCard || "";
    if (form.legalRepName) form.legalRepName.value = cust.legalRepName || "";
    if (form.legalRepTitle) form.legalRepTitle.value = cust.legalRepTitle || "";
    if (form.contactName) form.contactName.value = cust.contactName || "";
    if (form.contactPhone) form.contactPhone.value = cust.contactPhone || "";
    if (form.contactEmail) form.contactEmail.value = cust.contactEmail || "";
    if (form.address) form.address.value = cust.address || "";

    // Tự động sinh lại tiêu đề nếu chưa sửa tay
    if (!isTitleManualEdited) {
      const generated = autoGenerateTitle(quoteItems, cName);
      if (generated) {
        setTitle(generated);
      }
    }

    toast.success(`Đã liên kết dữ liệu từ khách hàng: ${cust.name}`);
  };

  const [taxSuggestionInput, setTaxSuggestionInput] = useState("");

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
        const d = res.data;
        if (d.name) {
          setCompanyName(d.name);
          if (form.companyName) form.companyName.value = d.name;
          if (!isTitleManualEdited || !title.trim()) {
            setTitle(autoGenerateTitle(quoteItems, d.name));
          }
        }
        if (d.legalRep && form.legalRepName) form.legalRepName.value = d.legalRep;
        if (d.address && form.address) {
          form.address.value = d.address;
        }
        if (d.orgType) {
          if (d.orgType.toLowerCase().includes("hộ kinh doanh")) {
            setCustomerType(CustomerType.HO_KINH_DOANH);
          } else {
            setCustomerType(CustomerType.DOANH_NGHIEP);
          }
        }
        if (form.taxAgent) {
          form.taxAgent.value = d.taxDepartment || "";
        }

        if (d.existingCustomer) {
          toast.warning(
            `MST [${d.taxID}] đã thuộc hồ sơ khách hàng: ${d.existingCustomer.name} (${d.existingCustomer.fileCode || "Chưa có mã"}). Bạn nên chọn 'Liên kết khách hàng cũ' ở phía trên!`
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

  // Grand total from quote items
  const subtotal = activeQuoteItems.reduce((sum, it) => sum + it.amount, 0);
  const discountAmount = Math.round((subtotal * discountPercent) / 100);
  const afterDiscount = subtotal - discountAmount;
  const vatAmount = Math.round((afterDiscount * vatPercent) / 100);
  const grandTotal = afterDiscount + vatAmount;
  const hasQuoteItems = quoteItems.length > 0;

  const formatVnd = (amount: number) => {
    return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(amount);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsSubmitting(true);
    const formData = new FormData(e.currentTarget);

    // Đảm bảo assigneeId được gán chính xác
    if (selectedAssigneeId) {
      formData.set("assigneeId", selectedAssigneeId);
    }

    // Đảm bảo companyName chính xác
    if (companyName) {
      formData.set("companyName", companyName);
    }

    // Giá trị cơ hội (dự toán)
    formData.set("value", String(grandTotal));

    // Nếu có chọn khách cũ, kế thừa ngầm các trường thuế sẵn có sang Lead
    if (selectedCust) {
      if (!formData.get("address") && selectedCust.address) {
        formData.set("address", selectedCust.address);
      }
      formData.set("businessField", selectedCust.businessField || "");
      formData.set("establishedAt", selectedCust.establishedAt ? new Date(selectedCust.establishedAt).toISOString().slice(0, 10) : "");
      formData.set("taxAgent", selectedCust.taxAgent || "");
      formData.set("vatMethod", selectedCust.vatMethod || "");
      formData.set("taxPeriod", selectedCust.taxPeriod || "");
      formData.set("firstTaxPeriod", selectedCust.firstTaxPeriod || "");
      formData.set("accountingSoft", selectedCust.accountingSoft || "");
      formData.set("invoiceSoft", selectedCust.invoiceSoft || "");
      formData.set("estimatedDocuments", selectedCust.estimatedDocuments == null ? "" : String(selectedCust.estimatedDocuments));
      formData.set("employeeCount", selectedCust.employeeCount == null ? "" : String(selectedCust.employeeCount));
      formData.set("hasPayrollBhxh", selectedCust.hasPayrollBhxh ? "true" : "false");
      formData.set("priorAccountingStatus", selectedCust.priorAccountingStatus || "");
      formData.set("priorTaxObligation", selectedCust.priorTaxObligation || "");
      formData.set("customFields", JSON.stringify({
        ...customFieldValues,
        annualRevenueRange: selectedCust.annualRevenueRange || "CHUA_RO",
        hasImportExport: selectedCust.hasImportExport ?? false,
        hasBranchesOrPos: selectedCust.hasBranchesOrPos ?? false,
      }));
    }

    // Inject quote data
    if (hasQuoteItems) {
      formData.set("quoteItems", JSON.stringify(quoteItems));
      formData.set("quoteGrandTotal", String(grandTotal));
    }
    formData.set("vatPercent", String(vatPercent));
    formData.set("discountPercent", String(discountPercent));

    try {
      const res = await confirmServiceWarning((warning) => createLeadAction(withServiceConfirmation(formData, warning)));
      if (res.success) {
        toast.success(res.message);
        onSuccess();
        handleClose();
      } else {
        toast.error(res.error || "Không thể tạo cơ hội bán hàng");
      }
    } catch {
      toast.error("Không thể kết nối đến máy chủ.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <SheetContent
        side="right"
        className="w-full md:w-[920px] lg:w-[1150px] xl:w-[1280px] max-w-[95vw] p-0 flex flex-col h-full bg-white dark:bg-zinc-950 border-l border-zinc-200 dark:border-zinc-800 shadow-2xl"
      >
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between shrink-0 bg-zinc-50/50 dark:bg-zinc-900/40">
          <div className="flex items-center gap-3">
            <div>
              <SheetTitle className="text-base font-bold text-zinc-900 dark:text-zinc-50">
                Tạo cơ hội bán hàng
              </SheetTitle>
            </div>
          </div>
        </div>

        {/* Drawer Form Container */}
        <form ref={formRef} onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          {/* Scrollable Content Body */}
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6 scrollbar-thin">
            
            {/* Title & Quick Regeneration */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1">
                  <span>Tên cơ hội</span>
                  <span className="text-red-500">*</span>
                </label>
                {quoteItems.some((it) => it.status !== "REMOVED") && (
                  <button
                    type="button"
                    onClick={() => {
                      const cleanComp = companyName.trim() || selectedCust?.name || "";
                      const generated = autoGenerateTitle(quoteItems, cleanComp);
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
                placeholder="Ví dụ: Dịch vụ Kế toán trọn gói 2026 - Công ty ABC..."
                className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30"
              />
            </div>

            {/* TÙY CHỌN: LIÊN KẾT KHÁCH HÀNG CŨ / SẴN CÓ */}
            <div ref={customerDropdownRef} className="relative">
              <input type="hidden" name="legalRepName" />
              <input type="hidden" name="legalRepTitle" />
              <input type="hidden" name="linkedCustomerId" value={selectedCustomerId} />
              
              {!selectedCust ? (
                <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 bg-zinc-50/60 dark:bg-zinc-900/30 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                      <span>Liên kết Khách hàng cũ</span>
                    </label>
                    <span className="text-[10px] text-zinc-400 dark:text-zinc-500 font-medium">
                      Tùy chọn
                    </span>
                  </div>

                  <div className="relative">
                    <Search className="h-4 w-4 absolute left-3 top-2.5 text-zinc-400" />
                    <input
                      type="text"
                      value={customerSearchQuery}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCustomerSearchQuery(val);
                        setIsCustomerDropdownOpen(val.trim().length > 0);
                      }}
                      placeholder="VD: KH0001, MST hoặc SĐT để tìm..."
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 pl-9 pr-8 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/20"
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
                    * Bỏ trống nếu tiếp nhận khách hàng mới.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-brand-200 dark:border-brand-800/60 bg-brand-50/40 dark:bg-brand-950/20 p-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="mt-0.5 shrink-0 text-brand-600 dark:text-brand-400">
                        {selectedCust.customerType === CustomerType.HO_KINH_DOANH ? (
                          <Store className="h-4 w-4" />
                        ) : (
                          <Building2 className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
                            {selectedCust.name}
                          </h4>
                          <span className="text-[10px] px-2 py-0.5 rounded-md font-mono font-bold bg-brand-100 dark:bg-brand-900/60 text-brand-700 dark:text-brand-300">
                            {selectedCust.fileCode || "Chưa có mã"}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400 mt-1">
                          {selectedCust.taxCode && (
                            <span>MST: <strong className="font-mono text-zinc-800 dark:text-zinc-200">{selectedCust.taxCode}</strong></span>
                          )}
                          {selectedCust.identityCard && !selectedCust.taxCode && (
                            <span>CCCD: <strong className="font-mono text-zinc-800 dark:text-zinc-200">{selectedCust.identityCard}</strong></span>
                          )}
                          {selectedCust.contactName && (
                            <span>Người LH: <strong>{selectedCust.contactName}</strong></span>
                          )}
                          {selectedCust.contactPhone && (
                            <span>SĐT: <span className="font-mono">{selectedCust.contactPhone}</span></span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCustomerSelect("")}
                      className="text-xs px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700 hover:text-red-500 transition-colors font-medium whitespace-nowrap shrink-0"
                    >
                      ✕ Đổi khách / Bỏ chọn
                    </button>
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-brand-100 dark:border-brand-900/40 flex items-center gap-1.5 text-[11px] text-brand-700 dark:text-brand-300">
                    <Check className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400 shrink-0" />
                    <span>Đã liên kết khách hàng.</span>
                  </div>
                </div>
              )}
            </div>

            {/* KHỐI 1: THÔNG TIN KHÁCH HÀNG & PHÁP NHÂN */}
            <div className="space-y-4">
              <div className="flex items-center gap-2 pb-1 border-b border-zinc-100 dark:border-zinc-800/80">
                <div className="h-2 w-2 rounded-full bg-brand-500" />
                <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                  Thông tin Khách hàng &amp; Pháp nhân
                </h3>
              </div>

              {/* Phân loại khách hàng: Doanh nghiệp / Hộ kinh doanh */}
              <div>
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1.5">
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

              {/* Legal Name & MST */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    {customerType === CustomerType.DOANH_NGHIEP
                      ? "Tên pháp lý công ty"
                      : "Tên hộ kinh doanh"}{" "}
                    <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <Building2 className="h-4 w-4 absolute left-3 top-2.5 text-zinc-400" />
                    <input
                      ref={companyNameInputRef}
                      name="companyName"
                      type="text"
                      required
                      value={companyName}
                      onChange={(e) => handleCompanyNameChange(e.target.value)}
                      placeholder={
                        customerType === CustomerType.DOANH_NGHIEP
                          ? "Công ty TNHH..."
                          : "Hộ kinh doanh Nguyễn Văn A..."
                      }
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent pl-9 pr-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/20"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                      {customerType === CustomerType.DOANH_NGHIEP ? (
                        <>Mã số thuế doanh nghiệp</>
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
                    defaultValue={selectedCust?.taxCode || selectedCust?.identityCard || ""}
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
                  <input type="hidden" name="identityCard" value="" />
                  <input type="hidden" name="taxAgent" defaultValue="" />
                </div>
                  <CustomerTaxSuggestion value={taxSuggestionInput} selectedId={selectedCustomerId} onSelect={(customer) => handleCustomerSelect(customer.id, customer)} />
              </div>

              {/* Assignee & Source */}
              <div className="grid gap-4 sm:grid-cols-2">
                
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

                {/* Nguồn cơ hội */}
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Nguồn cơ hội
                  </label>
                  <select
                    name="source"
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                  >
                    <option value="Website Lead">Website Lead</option>
                    <option value="Giới thiệu (Referral)">Giới thiệu</option>
                    <option value="Sự kiện Doanh nghiệp">Sự kiện Doanh nghiệp</option>
                    <option value="Cold Call">Cold Call</option>
                    <option value="Truyền thống">Khác</option>
                  </select>
                </div>
              </div>

              {/* Thông tin liên hệ (Contact Name, Phone, Email) */}
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Người liên hệ trao đổi
                  </label>
                  <div className="relative">
                    <User className="h-4 w-4 absolute left-3 top-2.5 text-zinc-400" />
                    <input
                      name="contactName"
                      type="text"
                      defaultValue={selectedCust?.contactName || ""}
                      placeholder="Ví dụ: Anh Nam..."
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent pl-9 pr-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                    />
                  </div>
                </div>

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
                      defaultValue={selectedCust?.contactPhone || ""}
                      placeholder="0912345678"
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent pl-9 pr-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                    Email liên hệ
                  </label>
                  <div className="relative">
                    <Mail className="h-4 w-4 absolute left-3 top-2.5 text-zinc-400" />
                    <input
                      name="contactEmail"
                      type="email"
                      defaultValue={selectedCust?.contactEmail || ""}
                      placeholder="contact@company.com"
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent pl-9 pr-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Địa chỉ trụ sở / Khu vực hoạt động (Tùy chọn) */}
              <div>
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                  Địa chỉ trụ sở<span className="text-zinc-400 font-normal text-[11px]">(Tùy chọn)</span>
                </label>
                <div className="relative">
                  <MapPin className="h-4 w-4 absolute left-3 top-2.5 text-zinc-400" />
                  <input
                    name="address"
                    type="text"
                    defaultValue={selectedCust?.address || ""}
                    placeholder="Số nhà, tên đường, quận/huyện, tỉnh/thành..."
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent pl-9 pr-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none"
                  />
                </div>
              </div>

            </div>

            {/* KHỐI 2: DỰ TOÁN DỊCH VỤ & BÁO GIÁ SKU (LUÔN MỞ PHẲNG) */}
            <div className="space-y-3 pt-4 border-t border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    <Calculator className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                      Dịch vụ
                    </h3>
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-md font-mono">
                  {activeQuoteItems.length > 0 ? `${activeQuoteItems.length} dịch vụ` : "Tùy chọn"}
                </span>
              </div>

              {/* Quote Items Component */}
              <QuoteItemsFormSection
                customerId={selectedCustomerId}
                catalog={catalog}
                items={quoteItems}
                onChange={handleQuoteItemsChange}
                discountPercent={discountPercent}
                onDiscountChange={setDiscountPercent}
                vatPercent={vatPercent}
                onVatChange={setVatPercent}
              />
            </div>

            {/* Ghi chú tư vấn */}
            <div className="space-y-4 pt-4 border-t border-zinc-200 dark:border-zinc-800">
              {/* Ghi chú tư vấn ban đầu */}
              <div>
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                  Ghi chú
                </label>
                <textarea
                  name="note"
                  rows={2}
                  placeholder="Nhu cầu chi tiết hoặc các lưu ý tư vấn bán hàng..."
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none resize-none"
                />
              </div>
            </div>

            {/* Custom Fields */}
            {customFieldDefinitions.length > 0 && (
              <CustomFieldsFormSection
                definitions={customFieldDefinitions}
                values={customFieldValues}
                onChange={(key, val) => setCustomFieldValues((prev) => ({ ...prev, [key]: val }))}
              />
            )}

            {/* Hidden inputs */}
            <input type="hidden" name="customFields" value={JSON.stringify(customFieldValues)} />

          </div>

          {/* STICKY ACTION FOOTER Ở ĐÁY DRAWER */}
          <div className="shrink-0 border-t border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-sm px-6 py-3.5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 min-w-0">
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleResetForm}
                className="flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 px-3.5 py-2 text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors cursor-pointer"
                title="Xóa trắng và làm lại từ đầu"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Làm mới</span>
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex items-center gap-2 rounded-lg bg-brand-500 hover:bg-brand-600 active:bg-brand-700 text-white font-semibold text-xs px-5 py-2 shadow-sm transition-all disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Đang tạo...</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" />
                    <span>Tạo cơ hội</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
