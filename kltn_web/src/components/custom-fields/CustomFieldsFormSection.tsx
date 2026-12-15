"use client";

import React from "react";
import { CustomFieldDefinitionDto, parseCustomFieldOptions } from "@/lib/custom-fields/types";
import { DateField } from "@/components/ui/date-field";

interface CustomFieldsFormSectionProps {
  definitions: CustomFieldDefinitionDto[];
  customerType?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  values: Record<string, any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onChange: (key: string, value: any) => void;
  errors?: Record<string, string>;
}

export function CustomFieldsFormSection({
  definitions,
  customerType,
  values,
  onChange,
  errors = {},
}: CustomFieldsFormSectionProps) {
  const activeDefs = definitions
    .filter((d) => {
      if (!d.active) return false;
      if (d.entityType === "CUSTOMER" && customerType && d.applicableCustomerTypes) {
        const allowed = d.applicableCustomerTypes.split(",");
        return allowed.includes(customerType);
      }
      return true;
    })
    .sort((a, b) => a.order - b.order);

  if (activeDefs.length === 0) return null;

  return (
    <div className="space-y-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 p-4 sm:p-5 ">
      <div className="flex items-center gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-3">
        <div className="h-2 w-2 rounded-full bg-brand-500" />
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Thông tin mở rộng (Thuộc tính tùy biến)
        </h3>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {activeDefs.map((def) => {
          const val = values[def.fieldKey] ?? def.defaultValue ?? "";
          const errorMsg = errors[def.fieldKey];
          const options = parseCustomFieldOptions(def.options);

          return (
            <div key={def.id} className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {def.fieldLabel}
                {def.isRequired && <span className="text-red-500 ml-1">*</span>}
              </label>

              {def.fieldType === "TEXT" && (
                <input
                  type="text"
                  value={val}
                  onChange={(e) => onChange(def.fieldKey, e.target.value)}
                  placeholder={`Nhập ${def.fieldLabel.toLowerCase()}`}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              )}

              {def.fieldType === "NUMBER" && (
                <input
                  type="number"
                  value={val}
                  onChange={(e) => onChange(def.fieldKey, e.target.value === "" ? "" : Number(e.target.value))}
                  placeholder="0"
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              )}

              {def.fieldType === "DATE" && (
                <DateField
                  value={val}
                  onChange={(iso) => onChange(def.fieldKey, iso)}
                  placeholder="dd/mm/yyyy"
                />
              )}

              {def.fieldType === "SELECT" && (
                <select
                  value={val}
                  onChange={(e) => onChange(def.fieldKey, e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                >
                  <option value="">-- Chọn {def.fieldLabel.toLowerCase()} --</option>
                  {options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}

              {def.fieldType === "BOOLEAN" && (
                <label className="inline-flex items-center gap-2 cursor-pointer mt-1">
                  <input
                    type="checkbox"
                    checked={Boolean(val)}
                    onChange={(e) => onChange(def.fieldKey, e.target.checked)}
                    className="h-4 w-4 rounded border-zinc-300 dark:border-zinc-700 text-brand-500 focus:ring-brand-500"
                  />
                  <span className="text-sm text-zinc-700 dark:text-zinc-300">Có / Đồng ý</span>
                </label>
              )}

              {def.fieldType === "MULTI_SELECT" && (
                <div className="flex flex-wrap gap-2 p-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900">
                  {options.map((opt) => {
                    const currentArr = Array.isArray(val) ? val : [];
                    const isChecked = currentArr.includes(opt.value);
                    return (
                      <label key={opt.value} className="inline-flex items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer bg-zinc-100 dark:bg-zinc-800 px-2 py-1 rounded-md hover:bg-brand-50 dark:hover:bg-brand-950/30 transition-colors">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              onChange(def.fieldKey, [...currentArr, opt.value]);
                            } else {
                              onChange(def.fieldKey, currentArr.filter((v: string) => v !== opt.value));
                            }
                          }}
                          className="h-3.5 w-3.5 rounded text-brand-500 focus:ring-brand-500"
                        />
                        <span>{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              )}

              {errorMsg && <p className="text-xs text-red-500 mt-1">{errorMsg}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
