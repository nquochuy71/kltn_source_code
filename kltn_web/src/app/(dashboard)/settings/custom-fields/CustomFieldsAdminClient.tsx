"use client";

import React, { useState, useTransition } from "react";
import { CustomFieldEntityType, CustomFieldType } from "@prisma/client";
import {
  createCustomFieldDefinitionAction,
  toggleCustomFieldActiveAction,
  deleteCustomFieldDefinitionAction,
  updateCustomFieldDefinitionAction,
} from "@/modules/settings/custom-fields-actions";
import { toast } from "sonner";
import { Plus, Trash2, Power, Check, Info, Pencil } from "lucide-react";

interface CustomFieldDefinitionItem {
  id: string;
  entityType: CustomFieldEntityType;
  fieldKey: string;
  fieldLabel: string;
  fieldType: CustomFieldType;
  options?: string | null;
  isRequired: boolean;
  defaultValue?: string | null;
  order: number;
  active: boolean;
  applicableCustomerTypes?: string | null;
}

interface CustomFieldsAdminClientProps {
  initialDefinitions: CustomFieldDefinitionItem[];
}

const ENTITY_TYPE_LABELS: Record<CustomFieldEntityType, string> = {
  CUSTOMER: "Khách hàng (CRM)",
  CONTRACT: "Hợp đồng Dịch vụ",
  LEAD: "Cơ hội Bán hàng (Sales Lead)",
  TASK: "Công việc (Ops Task)",
  SOP_STEP: "Bước Quy trình SOP",
  USER: "Nhân sự (User Profile)",
};

const FIELD_TYPE_LABELS: Record<CustomFieldType, string> = {
  TEXT: "Văn bản (Text)",
  NUMBER: "Số (Number)",
  DATE: "Ngày tháng (Date)",
  SELECT: "Chọn đơn (Select)",
  BOOLEAN: "Công tắc (Boolean)",
  MULTI_SELECT: "Chọn nhiều (Multi-Select)",
};

export function CustomFieldsAdminClient({ initialDefinitions }: CustomFieldsAdminClientProps) {
  const [selectedEntity, setSelectedEntity] = useState<CustomFieldEntityType>("CUSTOMER");
  const [isPending, startTransition] = useTransition();
  const [showModal, setShowModal] = useState(false);
  const [editingField, setEditingField] = useState<CustomFieldDefinitionItem | null>(null);

  const [formState, setFormState] = useState({
    fieldKey: "",
    fieldLabel: "",
    fieldType: "TEXT" as CustomFieldType,
    options: "",
    isRequired: false,
    order: 0,
    applicableCustomerTypes: [] as string[],
  });

  const filteredDefs = initialDefinitions
    .filter((d) => d.entityType === selectedEntity)
    .sort((a, b) => a.order - b.order);

  const handleCloseModal = () => {
    setShowModal(false);
    setEditingField(null);
    setFormState({
      fieldKey: "",
      fieldLabel: "",
      fieldType: "TEXT",
      options: "",
      isRequired: false,
      order: 0,
      applicableCustomerTypes: [],
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const formData = new FormData();
    formData.append("entityType", selectedEntity);
    formData.append("fieldKey", formState.fieldKey);
    formData.append("fieldLabel", formState.fieldLabel);
    formData.append("fieldType", formState.fieldType);
    formData.append("options", formState.options);
    formData.append("isRequired", formState.isRequired ? "true" : "false");
    formData.append("order", String(formState.order));
    if (selectedEntity === "CUSTOMER") {
      formData.append("applicableCustomerTypes", formState.applicableCustomerTypes.join(","));
    }

    if (editingField) {
      formData.append("id", editingField.id);
      startTransition(async () => {
        const res = await updateCustomFieldDefinitionAction(formData);
        if (res.success) {
          toast.success(res.message);
          handleCloseModal();
        } else {
          toast.error(res.error || "Không thể cập nhật thuộc tính");
        }
      });
    } else {
      startTransition(async () => {
        const res = await createCustomFieldDefinitionAction(formData);
        if (res.success) {
          toast.success(res.message);
          handleCloseModal();
        } else {
          toast.error(res.error || "Không thể tạo thuộc tính");
        }
      });
    }
  };

  const handleToggleActive = (id: string, currentActive: boolean) => {
    startTransition(async () => {
      const res = await toggleCustomFieldActiveAction(id, !currentActive);
      if (res.success) {
        toast.success(res.message);
      } else {
        toast.error(res.error);
      }
    });
  };

  const handleDelete = (id: string) => {
    if (!confirm("Bạn có chắc chắn muốn xóa trường tùy biến này không?")) return;
    startTransition(async () => {
      const res = await deleteCustomFieldDefinitionAction(id);
      if (res.success) {
        toast.success(res.message);
      } else {
        toast.error(res.error);
      }
    });
  };

  return (
    <div className="space-y-6">
      <header className="border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              Quản lý Thuộc tính Tùy biến
            </h1>
          </div>

          <button
            onClick={() => setShowModal(true)}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-brand-500 hover:bg-brand-600 text-white px-4 py-2.5 text-sm font-semibold  transition-colors"
          >
            <Plus className="h-4 w-4" />
            <span>Thêm thuộc tính mới</span>
          </button>
        </div>
      </header>

      {/* Tabs đối tượng */}
      <div className="flex flex-wrap gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-2">
        {(Object.keys(ENTITY_TYPE_LABELS) as CustomFieldEntityType[]).map((type) => {
          const isActive = selectedEntity === type;
          return (
            <button
              key={type}
              onClick={() => setSelectedEntity(type)}
              className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
                isActive
                  ? "bg-brand-500 text-white "
                  : "bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800"
              }`}
            >
              {ENTITY_TYPE_LABELS[type]}
            </button>
          );
        })}
      </div>

      {/* Table danh sách các thuộc tính */}
      <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950  overflow-hidden">
        <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <h3 className="font-semibold text-zinc-900 dark:text-zinc-100 text-sm">
            Danh sách thuộc tính cho [{ENTITY_TYPE_LABELS[selectedEntity]}]
          </h3>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            Tổng cộng: {filteredDefs.length} trường
          </span>
        </div>

        {filteredDefs.length === 0 ? (
          <div className="p-12 text-center text-zinc-500 dark:text-zinc-400 text-sm space-y-2">
            <Info className="h-8 w-8 text-zinc-400 mx-auto" />
            <p>Chưa có thuộc tính tùy biến nào cho {ENTITY_TYPE_LABELS[selectedEntity]}.</p>
            <p className="text-xs text-zinc-400">Bấm nút &quot;Thêm thuộc tính mới&quot; ở trên để bổ sung trường thông tin.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-zinc-600 dark:text-zinc-400">
              <thead className="bg-zinc-50 dark:bg-zinc-900 text-xs uppercase font-semibold text-zinc-500 dark:text-zinc-400 border-b border-zinc-200 dark:border-zinc-800">
                <tr>
                  <th className="px-4 py-3">Thứ tự</th>
                  <th className="px-4 py-3">Tên Nhãn (Label)</th>
                  <th className="px-4 py-3">Mã Trường (Key)</th>
                  <th className="px-4 py-3">Kiểu Dữ liệu</th>
                  <th className="px-4 py-3">Bắt buộc</th>
                  {selectedEntity === "CUSTOMER" && <th className="px-4 py-3">Áp dụng cho</th>}
                  <th className="px-4 py-3">Tùy chọn (Options)</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {filteredDefs.map((item) => (
                  <tr key={item.id} className="hover:bg-zinc-50/50 dark:hover:bg-zinc-900/50 transition-colors">
                    <td className="px-4 py-3.5 font-medium text-zinc-900 dark:text-zinc-100">{item.order}</td>
                    <td className="px-4 py-3.5 font-medium text-zinc-900 dark:text-zinc-100">{item.fieldLabel}</td>
                    <td className="px-4 py-3.5 font-mono text-xs text-brand-600 dark:text-brand-400 bg-brand-50/50 dark:bg-brand-950/30 px-2 py-0.5 rounded w-fit">
                      {item.fieldKey}
                    </td>
                    <td className="px-4 py-3.5">{FIELD_TYPE_LABELS[item.fieldType]}</td>
                    <td className="px-4 py-3.5">
                      {item.isRequired ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 px-2 py-0.5 rounded-md">
                          <Check className="h-3 w-3" /> Có
                        </span>
                      ) : (
                        <span className="text-xs text-zinc-400">Không</span>
                      )}
                    </td>
                    {selectedEntity === "CUSTOMER" && (
                      <td className="px-4 py-3.5 text-xs">
                        {(() => {
                          if (!item.applicableCustomerTypes) return <span className="text-zinc-400 italic">Tất cả</span>;
                          const types = item.applicableCustomerTypes.split(",");
                          const typeLabelsMap: Record<string, string> = {
                            DOANH_NGHIEP: "DN",
                            HO_KINH_DOANH: "Hộ KD",
                          };
                          return types.map((t) => typeLabelsMap[t] || t).join(", ");
                        })()}
                      </td>
                    )}
                    <td className="px-4 py-3.5 text-xs text-zinc-500 truncate max-w-[200px]">
                      {item.options || "—"}
                    </td>
                    <td className="px-4 py-3.5 text-right space-x-2">
                      <button
                        onClick={() => handleToggleActive(item.id, item.active)}
                        className={`p-1.5 rounded-lg border transition-colors ${
                          item.active
                            ? "border-green-300 bg-green-50 text-green-700 dark:bg-green-950/40 dark:text-green-400"
                            : "border-zinc-300 bg-zinc-100 text-zinc-400 dark:bg-zinc-800"
                        }`}
                        title={item.active ? "Tắt trường này" : "Bật trường này"}
                      >
                        <Power className="h-4 w-4" />
                      </button>

                      <button
                        onClick={() => {
                          setEditingField(item);
                          setFormState({
                            fieldKey: item.fieldKey,
                            fieldLabel: item.fieldLabel,
                            fieldType: item.fieldType,
                            options: item.options || "",
                            isRequired: item.isRequired,
                            order: item.order,
                            applicableCustomerTypes: item.applicableCustomerTypes
                              ? item.applicableCustomerTypes.split(",")
                              : [],
                          });
                          setShowModal(true);
                        }}
                        className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                        title="Sửa trường"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>

                      <button
                        onClick={() => handleDelete(item.id)}
                        className="p-1.5 rounded-lg border border-red-200 bg-red-50 text-red-600 dark:bg-red-950/40 dark:border-red-900 dark:text-red-400 hover:bg-red-100 transition-colors"
                        title="Xóa trường"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Thêm thuộc tính mới */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg p-6 w-full max-w-md shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <h3 className="font-bold text-lg text-zinc-900 dark:text-zinc-50">
                {editingField
                  ? `Chỉnh sửa thuộc tính [${editingField.fieldKey}]`
                  : `Thêm thuộc tính cho [${ENTITY_TYPE_LABELS[selectedEntity]}]`}
              </h3>
              <button
                onClick={handleCloseModal}
                className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Mã trường (Key - dùng lưu DB JSON)*
                </label>
                <input
                  type="text"
                  required
                  disabled={!!editingField}
                  placeholder="ví dụ: office_scale, credit_limit"
                  value={formState.fieldKey}
                  onChange={(e) => setFormState({ ...formState, fieldKey: e.target.value })}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 font-mono disabled:opacity-60 disabled:bg-zinc-100 dark:disabled:bg-zinc-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Tên Nhãn hiển thị (Label)*
                </label>
                <input
                  type="text"
                  required
                  placeholder="ví dụ: Quy mô văn phòng, Hạn mức tín dụng"
                  value={formState.fieldLabel}
                  onChange={(e) => setFormState({ ...formState, fieldLabel: e.target.value })}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    Kiểu Dữ liệu*
                  </label>
                  <select
                    value={formState.fieldType}
                    onChange={(e) => setFormState({ ...formState, fieldType: e.target.value as CustomFieldType })}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                  >
                    {(Object.keys(FIELD_TYPE_LABELS) as CustomFieldType[]).map((ft) => (
                      <option key={ft} value={ft}>
                        {FIELD_TYPE_LABELS[ft]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    Thứ tự sắp xếp
                  </label>
                  <input
                    type="number"
                    value={formState.order}
                    onChange={(e) => setFormState({ ...formState, order: Number(e.target.value) })}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                  />
                </div>
              </div>

              {(formState.fieldType === "SELECT" || formState.fieldType === "MULTI_SELECT") && (
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    Các tùy chọn (phân cách bằng dấu phẩy)*
                  </label>
                  <textarea
                    rows={2}
                    placeholder="ví dụ: Dưới 10 người, 10-50 người, Trên 50 người"
                    value={formState.options}
                    onChange={(e) => setFormState({ ...formState, options: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                  />
                </div>
              )}

              {selectedEntity === "CUSTOMER" && (
                <div className="space-y-1.5 border-t border-zinc-100 dark:border-zinc-800/50 pt-3">
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Nhóm khách hàng áp dụng (Bỏ trống = Áp dụng tất cả)
                  </label>
                  <div className="grid grid-cols-2 gap-2 mt-1">
                    {[
                      { value: "DOANH_NGHIEP", label: "Doanh nghiệp / Công ty" },
                      { value: "HO_KINH_DOANH", label: "Hộ kinh doanh" },
                    ].map((t) => {
                      const checked = formState.applicableCustomerTypes.includes(t.value);
                      return (
                        <label key={t.value} className="inline-flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer hover:text-brand-500">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const nextTypes = e.target.checked
                                ? [...formState.applicableCustomerTypes, t.value]
                                : formState.applicableCustomerTypes.filter((x) => x !== t.value);
                              setFormState({ ...formState, applicableCustomerTypes: nextTypes });
                            }}
                            className="h-3.5 w-3.5 rounded border-zinc-300 dark:border-zinc-700 text-brand-500 focus:ring-brand-500"
                          />
                          <span>{t.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  id="isRequired"
                  checked={formState.isRequired}
                  onChange={(e) => setFormState({ ...formState, isRequired: e.target.checked })}
                  className="h-4 w-4 rounded border-zinc-300 dark:border-zinc-700 text-brand-500 focus:ring-brand-500"
                />
                <label htmlFor="isRequired" className="text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer">
                  Bắt buộc nhập dữ liệu trường này
                </label>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-zinc-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="px-4 py-2 text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="px-4 py-2 text-xs font-semibold text-white bg-brand-500 hover:bg-brand-600 rounded-lg disabled:opacity-50"
                >
                  {isPending ? "Đang lưu..." : editingField ? "Cập nhật thuộc tính" : "Lưu thuộc tính"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
