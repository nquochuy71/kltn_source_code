import { z } from "zod";
import { CustomFieldDefinitionDto, parseCustomFieldOptions } from "./types";

export function buildDynamicCustomFieldsSchema(definitions: CustomFieldDefinitionDto[]) {
  const schemaShape: Record<string, z.ZodTypeAny> = {};

  for (const def of definitions) {
    if (!def.active) continue;

    let fieldSchema: z.ZodTypeAny;

    switch (def.fieldType) {
      case "NUMBER": {
        const numSchema = z.coerce.number();
        if (def.isRequired) {
          fieldSchema = numSchema;
        } else {
          fieldSchema = z.preprocess((val) => (val === "" || val === null ? undefined : val), numSchema.optional().nullable());
        }
        break;
      }

      case "BOOLEAN": {
        fieldSchema = z.preprocess(
          (val) => val === true || val === "true" || val === "1" || val === 1,
          z.boolean()
        );
        if (!def.isRequired) {
          fieldSchema = fieldSchema.optional();
        }
        break;
      }

      case "DATE": {
        if (def.isRequired) {
          fieldSchema = z.string().min(1, `${def.fieldLabel} là bắt buộc`);
        } else {
          fieldSchema = z.string().optional().nullable();
        }
        break;
      }

      case "SELECT": {
        const validOptions = parseCustomFieldOptions(def.options).map((o) => o.value);
        if (def.isRequired) {
          fieldSchema = z.string().min(1, `${def.fieldLabel} là bắt buộc`);
          if (validOptions.length > 0) {
            fieldSchema = fieldSchema.refine((val) => validOptions.includes(val as string), {
              message: `Giá trị ${def.fieldLabel} không hợp lệ`,
            });
          }
        } else {
          fieldSchema = z.string().optional().nullable();
        }
        break;
      }

      case "MULTI_SELECT": {
        fieldSchema = z.array(z.string());
        if (def.isRequired) {
          fieldSchema = (fieldSchema as z.ZodArray<z.ZodString>).min(1, `${def.fieldLabel} phải chọn ít nhất 1 giá trị`);
        } else {
          fieldSchema = fieldSchema.optional();
        }
        break;
      }

      case "TEXT":
      default: {
        if (def.isRequired) {
          fieldSchema = z.string().min(1, `${def.fieldLabel} là bắt buộc`);
        } else {
          fieldSchema = z.string().optional().nullable();
        }
        break;
      }
    }

    schemaShape[def.fieldKey] = fieldSchema;
  }

  return z.object(schemaShape);
}
