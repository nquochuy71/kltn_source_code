"use client";

import React, { useState } from "react";
import {
  Plus,
  Trash2,
  Package,
  RotateCcw,
  Tag,
  CornerDownRight,
} from "lucide-react";

import { toast } from "sonner";
import { ServiceLineInput } from "@/components/ui/service-line-input";
import { useCustomerServicesHistory } from "./CustomerServicesSummaryCard";

export type ServiceCatalogItem = {
  id: string;
  code: string;
  name: string;
  category: string;
  basePrice: number;
  unit: string | null;
  serviceType?: string;
  taxPeriodType?: string;
};

export type QuoteItem = {
  id?: string;
  isNew?: boolean;
  serviceCatalogId?: string;
  serviceName: string;
  billingType: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  note?: string;
  applicablePeriod?: string;
  scopeIncluded?: string;
  scopeExcluded?: string;
  documentVolume?: string;
  status?: string; // "ACTIVE" | "REMOVED"
  cancelReason?: string | null;
  cancelledAt?: string | Date | null;
  cancelledById?: string | null;
};

interface QuoteItemsFormSectionProps {
  customerId?: string;
  catalog: ServiceCatalogItem[];
  items: QuoteItem[];
  onChange: (items: QuoteItem[]) => void;
  discountPercent: number;
  onDiscountChange: (v: number) => void;
  vatPercent: number;
  onVatChange: (v: number) => void;
  leadStatus?: string;
  readOnly?: boolean;
}

const VND = (n: number) => new Intl.NumberFormat("vi-VN").format(n);

function normalizeText(text: string): string {
  return (text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function QuoteItemsFormSection({
  customerId,
  catalog,
  items,
  onChange,
  discountPercent,
  onDiscountChange,
  vatPercent,
  onVatChange,
  leadStatus = "NEW",
  readOnly = false,
}: QuoteItemsFormSectionProps) {
  const [focusLine, setFocusLine] = useState<number | null>(null);

  const history = useCustomerServicesHistory(customerId ?? "");
  const isQuotedOrLater = leadStatus === "QUOTED" || leadStatus === "WAITING_SIGN";
  const isLocked = leadStatus === "WON" || leadStatus === "LOST" || readOnly;

  // Determine billing type from catalog item
  const detectBillingType = (cat: ServiceCatalogItem): string => {
    const code = (cat.code || "").toUpperCase();
    const name = normalizeText(cat.name);
    const unit = (cat.unit || "").toLowerCase();

    if (
      code.includes("QUY") ||
      name.includes("theo quy") ||
      name.includes("hang quy") ||
      unit.includes("quy") ||
      cat.taxPeriodType === "QUARTERLY"
    ) {
      return "DINH_KY_QUY";
    }
    if (
      code.includes("NAM") ||
      name.includes("theo nam") ||
      name.includes("hang nam") ||
      unit.includes("nam") ||
      cat.taxPeriodType === "YEARLY"
    ) {
      return "DINH_KY_NAM";
    }
    if (
      code.includes("THANG") ||
      name.includes("theo thang") ||
      name.includes("hang thang") ||
      unit.includes("thang") ||
      cat.taxPeriodType === "MONTHLY" ||
      cat.serviceType === "RECURRING"
    ) {
      return "DINH_KY_THANG";
    }
    return "ONEOFF";
  };

  const handleSelectCatalogItem = (found: ServiceCatalogItem, index: number): boolean => {
    if (isLocked) return false;
    const current = items[index];
    if (current.serviceCatalogId === found.id) {
      onChange(items.map((item, itemIndex) => itemIndex === index ? { ...item, serviceName: found.name } : item));
      return true;
    }
    const bType = detectBillingType(found);
    let unitPrice = found.basePrice || 0;
    if (customerId) {
      const previous = history?.history?.services.find((service) => service.serviceCatalog.code === found.code);
      if (previous?.status === "ACTIVE" && found.serviceType === "RECURRING") {
        toast.error("Khách hàng đang sử dụng dịch vụ này. Hãy lập phụ lục nếu cần điều chỉnh đơn giá.");
        return false;
      }
      if (previous?.status === "PAUSED") {
        if (previous.negotiatedPrice !== null) unitPrice = Number(previous.negotiatedPrice);
        toast.info("Dịch vụ đang tạm ngưng. Kiểm tra giá tham chiếu khi đề xuất tái kích hoạt.");
      }
      if (previous?.status === "ENDED") {
        const price = previous.negotiatedPrice;
        toast.info(price === null ? "Khách hàng từng sử dụng dịch vụ này."
          : "Khách hàng từng sử dụng dịch vụ này với đơn giá " + VND(Number(price)) + " đ.");
      }
    }
    onChange(items.map((item, itemIndex) => itemIndex === index ? {
      ...item, serviceCatalogId: found.id, serviceName: found.name, billingType: bType,
      unitPrice, amount: current.quantity * unitPrice, applicablePeriod: undefined,
    } : item));
    return true;
  };

  const handleAddLine = () => {
    if (isLocked) return;
    setFocusLine(items.length);
    onChange([...items, {
      isNew: true, serviceName: "", billingType: "ONEOFF", quantity: 1,
      unitPrice: 0, amount: 0, status: "ACTIVE",
    }]);
  };

  const handleUseText = (index: number) => {
    if (isLocked) return;
    onChange(items.map((item, itemIndex) => itemIndex === index ? {
      ...item, serviceCatalogId: undefined, serviceName: item.serviceName.trim(), applicablePeriod: undefined,
    } : item));
  };

  // Luồng xóa thông minh:
  // - Nếu là dòng mới thêm trong phiên (isNew: true hoặc chưa có id): Xóa thẳng tay tức thì khỏi mảng, không ghi nhật ký.
  // - Nếu là dòng cũ đã lưu trước đó trong CSDL (id && !isNew): Đánh dấu chờ hủy (status = REMOVED) và hiện nút [Hoàn tác] tại chỗ.
  const handleTriggerRemove = (actualIdx: number) => {
    if (isLocked) return;
    setFocusLine(null);
    const item = items[actualIdx];
    const isPersistedItem = Boolean(item?.id && !item?.isNew);

    if (isPersistedItem) {
      onChange(
        items.map((it, i) => {
          if (i !== actualIdx) return it;
          return {
            ...it,
            status: "REMOVED",
            cancelledAt: it.cancelledAt || new Date().toISOString(),
          };
        })
      );
    } else {
      onChange(items.filter((_, i) => i !== actualIdx));
    }
  };

  // Hoàn tác lại dòng đã đánh dấu xóa mềm
  const handleRestore = (actualIdx: number) => {
    if (isLocked) return;
    onChange(
      items.map((it, i) => {
        if (i !== actualIdx) return it;
        return {
          ...it,
          status: "ACTIVE",
          cancelReason: null,
          cancelledAt: null,
        };
      })
    );
  };

  const handleUpdate = (
    actualIdx: number,
    field: keyof QuoteItem,
    value: string | number
  ) => {
    if (isLocked) return;
    onChange(
      items.map((it, i) => {
        if (i !== actualIdx) return it;
        const updated = { ...it, [field]: value };
        if (field === "quantity" || field === "unitPrice") {
          updated.amount = Number(updated.quantity) * Number(updated.unitPrice);
        }
        return updated;
      })
    );
  };

  // Tách dòng có hiệu lực để tính tài chính
  const activeItems = items.filter((it) => it.status !== "REMOVED");
  const subtotal = activeItems.reduce((sum, it) => sum + it.amount, 0);
  const discountAmount = Math.round((subtotal * discountPercent) / 100);
  const afterDiscount = subtotal - discountAmount;
  const vatAmount = Math.round((afterDiscount * vatPercent) / 100);
  const grandTotal = afterDiscount + vatAmount;

  return (
    <div className="space-y-4">
      {isQuotedOrLater && <p className="text-xs font-medium text-amber-700">Đang thương lượng (Bật lưu vết khi Lưu)</p>}

      <div className="rounded-lg border border-zinc-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[760px]">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/80 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                <th className="py-2.5 px-3 w-10 text-center">#</th>
                <th className="py-2.5 px-3 min-w-[280px]">Dịch vụ</th>
                <th className="py-2.5 px-2 w-32">Chu kỳ</th>
                <th className="py-2.5 px-2 w-24 text-center">Số lượng</th>
                <th className="py-2.5 px-3 w-36 text-right">Đơn giá</th>
                <th className="py-2.5 px-3 w-36 text-right">Thành tiền</th>
                {!isLocked && <th className="py-2.5 px-2 w-24 text-center">Thao tác</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60 text-xs">
              {items.map((item, index) => {
                const isRemoved = item.status === "REMOVED";

                return (
                  <tr
                    key={item.id || index}
                    className={`transition-colors group ${
                      isRemoved
                        ? "bg-red-50/30 dark:bg-red-950/20 text-zinc-400"
                        : "hover:bg-zinc-50/60 dark:hover:bg-zinc-900/40 text-zinc-900 dark:text-zinc-100"
                    }`}
                  >
                    {/* STT */}
                    <td className="py-2 px-3 text-center font-bold text-zinc-400 select-none">
                      {index + 1}
                    </td>

                    {/* Dịch vụ: chọn danh mục hoặc nhập trực tiếp */}
                    <td className="py-2 px-3 space-y-1">
                      <div className="flex items-center gap-1.5">
                        {item.serviceCatalogId ? (
                          <span title="Dịch vụ từ Danh mục chuẩn" className="inline-flex shrink-0">

                          </span>
                        ) : (
                          <span title="Dịch vụ tùy biến" className="inline-flex shrink-0">
                            <Tag className="h-3.5 w-3.5 text-zinc-400" />
                          </span>
                        )}
                        <ServiceLineInput value={item.serviceName} catalog={catalog}
                          disabled={isLocked || isRemoved} focusRequested={focusLine === index} rowNumber={index + 1}
                          onChange={(value) => handleUpdate(index, "serviceName", value)}
                          onSelect={(service) => handleSelectCatalogItem(service, index)} onUseText={() => handleUseText(index)} />
                        {isRemoved && (
                          <span className="rounded bg-red-100 dark:bg-red-900/60 px-2 py-0.5 text-[10px] font-semibold text-red-700 dark:text-red-300 shrink-0">
                            Chờ loại bỏ khi Lưu
                          </span>
                        )}
                      </div>

                      {!isRemoved && catalog.some((entry) => entry.id === item.serviceCatalogId
                        && (entry.code === "KT-BCTC-QTN" || entry.serviceType === "YEARLY")) && (
                        <label className="flex items-center gap-2 pl-5 text-xs">
                          Niên độ
                          <input
                            inputMode="numeric"
                            pattern="[0-9]{4}"
                            maxLength={4}
                            required
                            disabled={isLocked}
                            value={item.applicablePeriod ?? ""}
                            onChange={(event) => handleUpdate(index, "applicablePeriod", event.target.value)}
                            placeholder="YYYY"
                            className="w-20 rounded border border-brand-200 px-2 py-1"
                          />
                        </label>
                      )}
                      {isRemoved && (
                        <div className="flex items-center gap-1.5 pl-5">
                          <CornerDownRight className="h-3 w-3 text-red-300 dark:text-red-800 shrink-0" />
                          <input
                            type="text"
                            disabled={isLocked}
                            value={item.cancelReason || ""}
                            onChange={(e) => handleUpdate(index, "cancelReason", e.target.value)}
                            placeholder="Nhập lý do loại bỏ (tùy chọn, vd: Khách chê đắt, tạm hoãn)..."
                            className="flex-1 rounded border border-red-200 dark:border-red-900/50 bg-white/80 dark:bg-zinc-900/80 px-2 py-0.5 text-[11px] text-red-700 dark:text-red-300 placeholder:text-red-400 focus:outline-none"
                          />
                        </div>
                      )}
                    </td>

                    {/* Chu kỳ */}
                    <td className="py-2 px-2">
                      <select
                        disabled={isLocked || isRemoved}
                        value={item.billingType}
                        onChange={(e) => handleUpdate(index, "billingType", e.target.value)}
                        className={`w-full rounded-md border px-2 py-1 text-[11px] font-semibold focus:outline-none disabled:opacity-60 transition-colors ${
                          isRemoved
                            ? "border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 text-zinc-400"
                            : item.billingType === "DINH_KY_THANG"
                            ? "border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                            : item.billingType === "DINH_KY_QUY"
                            ? "border-blue-200 dark:border-blue-800/60 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300"
                            : item.billingType === "DINH_KY_NAM"
                            ? "border-purple-200 dark:border-purple-800/60 bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300"
                            : "border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300"
                        }`}
                      >
                        <option value="ONEOFF">Vụ việc</option>
                        <option value="DINH_KY_THANG">Theo Tháng</option>
                        <option value="DINH_KY_QUY">Theo Quý</option>
                        <option value="DINH_KY_NAM">Theo Năm</option>
                      </select>
                    </td>

                    {/* Số lượng */}
                    <td className="py-2 px-2">
                      <input
                        type="number"
                        disabled={isLocked || isRemoved}
                        min={1}
                        value={item.quantity}
                        onChange={(e) =>
                          handleUpdate(
                            index,
                            "quantity",
                            Math.max(1, parseInt(e.target.value) || 1)
                          )
                        }
                        className={`w-full rounded-md border border-zinc-200 dark:border-zinc-700 px-1.5 py-1 text-center font-bold text-xs focus:border-brand-500 focus:outline-none disabled:opacity-60 ${
                          isRemoved
                            ? "line-through text-zinc-400 bg-zinc-100 dark:bg-zinc-900"
                            : "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                        }`}
                      />
                    </td>

                    {/* Đơn giá */}
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        disabled={isLocked || isRemoved}
                        min={0}
                        step={1000}
                        value={item.unitPrice}
                        onChange={(e) =>
                          handleUpdate(
                            index,
                            "unitPrice",
                            Math.max(0, parseFloat(e.target.value) || 0)
                          )
                        }
                        className={`w-full rounded-md border border-zinc-200 dark:border-zinc-700 px-2 py-1 text-right font-mono text-xs focus:border-brand-500 focus:outline-none disabled:opacity-60 ${
                          isRemoved
                            ? "line-through text-zinc-400 bg-zinc-100 dark:bg-zinc-900"
                            : "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                        }`}
                      />
                    </td>

                    {/* Thành tiền */}
                    <td className="py-2 px-3 text-right">
                      <span
                        className={`font-bold font-mono text-xs ${
                          isRemoved
                            ? "line-through text-zinc-400"
                            : "text-zinc-900 dark:text-zinc-100"
                        }`}
                      >
                        {VND(item.amount)} đ
                      </span>
                    </td>

                    {/* Nút Thao tác */}
                    {!isLocked && (
                      <td className="py-2 px-2 text-center">
                        {isRemoved ? (
                          <button
                            type="button"
                            onClick={() => handleRestore(index)}
                            className="inline-flex items-center gap-1 rounded-md border border-brand-200 dark:border-brand-800 bg-brand-50/80 hover:bg-brand-100 dark:bg-brand-950/50 dark:hover:bg-brand-900/60 px-2.5 py-1 text-[11px] font-semibold text-brand-700 dark:text-brand-300 transition-colors shadow-2xs cursor-pointer"
                            title="Khôi phục lại dòng dịch vụ này"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Hoàn tác</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleTriggerRemove(index)}
                            className="p-1 rounded-md text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                            title={
                              item.id && !item.isNew
                                ? "Đánh dấu loại bỏ dịch vụ này (chỉ chốt khi bấm Lưu)"
                                : "Xóa dòng này"
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
              {!isLocked && <tr>
                <td />
                <td colSpan={6} className="px-3 py-3">
                  <button type="button" onClick={handleAddLine}
                    className="inline-flex items-center gap-1.5 rounded text-sm font-medium text-brand-600 hover:text-brand-700 focus-visible:outline-brand-500">
                    <Plus className="h-4 w-4" aria-hidden="true" /> Thêm một dòng
                  </button>
                </td>
              </tr>}
              {isLocked && items.length === 0 && <tr><td colSpan={6} className="px-3 py-6 text-center text-sm text-zinc-500">Chưa có dịch vụ.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. Financial Summary Card */}
      <div className="ml-auto w-full max-w-md space-y-2.5">
        <div className="flex items-center justify-between text-zinc-600 dark:text-zinc-400 text-xs">
          <span>Tạm tính:</span>
          <span className="font-semibold font-mono text-zinc-900 dark:text-zinc-100">
            {VND(subtotal)} đ
          </span>
        </div>

        <div className="flex items-center justify-between text-zinc-600 dark:text-zinc-400 text-xs">
          <span className="flex items-center gap-1.5">
            Chiết khấu thương mại:
            <span className="inline-flex items-center rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-1.5 py-0.5">
              <input
                type="number"
                disabled={isLocked}
                min={0}
                max={100}
                value={discountPercent}
                onChange={(e) =>
                  onDiscountChange(Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)))
                }
                className="w-8 text-center text-xs font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none disabled:opacity-60"
              />
              <span className="text-[10px] text-zinc-400">%</span>
            </span>
          </span>
          <span className="font-semibold font-mono text-amber-600 dark:text-amber-400">
            -{VND(discountAmount)} đ
          </span>
        </div>

        <div className="flex items-center justify-between text-zinc-600 dark:text-zinc-400 text-xs">
          <span className="flex items-center gap-1.5">
            Thuế Giá trị gia tăng (VAT):
            <span className="inline-flex items-center rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-1.5 py-0.5">
              <input
                type="number"
                disabled={isLocked}
                min={0}
                max={30}
                value={vatPercent}
                onChange={(e) => onVatChange(Math.max(0, parseFloat(e.target.value) || 0))}
                className="w-8 text-center text-xs font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none disabled:opacity-60"
              />
              <span className="text-[10px] text-zinc-400">%</span>
            </span>
          </span>
          <span className="font-semibold font-mono text-zinc-900 dark:text-zinc-100">
            +{VND(vatAmount)} đ
          </span>
        </div>

        <div className="pt-2.5 border-t border-zinc-200 dark:border-zinc-700/80 flex items-center justify-between">
          <div className="space-y-0.5">
            <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wide">
              Tổng cộng thanh toán:
            </span>
            <p className="text-[10px] text-zinc-400">Đã bao gồm VAT &amp; Chiết khấu</p>
          </div>
          <span className="text-lg font-extrabold font-mono text-brand-600 dark:text-brand-400">
            {new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(
              grandTotal
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
