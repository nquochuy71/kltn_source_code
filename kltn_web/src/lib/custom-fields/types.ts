import { CustomFieldEntityType, CustomFieldType } from "@prisma/client";

export type { CustomFieldEntityType, CustomFieldType };

export interface CustomFieldDefinitionDto {
  id: string;
  entityType: CustomFieldEntityType;
  fieldKey: string;
  fieldLabel: string;
  fieldType: CustomFieldType;
  options?: string | null; // JSON string or comma-separated options for SELECT / MULTI_SELECT
  isRequired: boolean;
  defaultValue?: string | null;
  order: number;
  active: boolean;
  applicableCustomerTypes?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export type CustomFieldValuesMap = Record<string, string | number | boolean | string[] | null>;

export interface CustomFieldOption {
  label: string;
  value: string;
}

export function parseCustomFieldOptions(rawOptions?: string | null): CustomFieldOption[] {
  if (!rawOptions) return [];
  try {
    const parsed = JSON.parse(rawOptions);
    if (Array.isArray(parsed)) {
      return parsed.map((item) => {
        if (typeof item === "string") return { label: item, value: item };
        return { label: item.label || item.value, value: item.value || item.label };
      });
    }
  } catch {
    // Fallback: comma separated string
    return rawOptions
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((item) => ({ label: item, value: item }));
  }
  return [];
}
