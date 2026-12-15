"use client";

import React from "react";
import { CustomFieldDefinitionDto } from "@/lib/custom-fields/types";
import { formatDate } from "@/lib/format";

interface CustomFieldsViewSectionProps {
  definitions: CustomFieldDefinitionDto[];
  customerType?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  values: Record<string, any> | null | undefined;
  className?: string;
}

export function CustomFieldsViewSection({
  definitions,
  customerType,
  values,
  className = "",
}: CustomFieldsViewSectionProps) {
  if (!values || typeof values !== "object") return null;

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

  const populatedDefs = activeDefs.filter((d) => {
    const val = values[d.fieldKey];
    return val !== undefined && val !== null && val !== "" && (!Array.isArray(val) || val.length > 0);
  });

  if (populatedDefs.length === 0) return null;

  return (
    <div className={`space-y-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 p-4  ${className}`}>
      <div className="flex items-center gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-2">
        <div className="h-2 w-2 rounded-full bg-brand-500" />
        <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
          Thông tin thuộc tính tùy biến
        </h4>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
        {populatedDefs.map((def) => {
          const val = values[def.fieldKey];
          let displayVal: string = "";

          if (def.fieldType === "BOOLEAN") {
            displayVal = val ? "Có (Có áp dụng)" : "Không";
          } else if (def.fieldType === "DATE" && typeof val === "string") {
            displayVal = formatDate(val);
          } else if (def.fieldType === "MULTI_SELECT" && Array.isArray(val)) {
            displayVal = val.join(", ");
          } else if (def.fieldType === "NUMBER" && typeof val === "number") {
            displayVal = new Intl.NumberFormat("vi-VN").format(val);
          } else {
            displayVal = String(val);
          }

          return (
            <div key={def.id} className="space-y-0.5">
              <span className="text-xs text-zinc-500 dark:text-zinc-400 font-medium block">
                {def.fieldLabel}:
              </span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {displayVal}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
