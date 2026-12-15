import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { ValidationError } from "@/lib/errors";
import { ReadQueryPlanSchema, getQueryPlanDomain, type ReadQueryPlan } from "./query-plan";

const ParameterDefinitionSchema = z.object({
  type: z.enum(["string", "boolean", "integer"]),
  description: z.string().trim().max(500).optional(),
  enum: z.array(z.string()).max(100).optional(),
  default: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
});

export const QueryPlanParametersSchema = z.object({
  type: z.literal("object"),
  properties: z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/), ParameterDefinitionSchema).default({}),
  required: z.array(z.string()).max(50).default([]),
});

export type QueryPlanParameters = z.infer<typeof QueryPlanParametersSchema>;

const QueryPlanArgumentValueSchema = z.union([
  z.string().max(2_000),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);

const QueryPlanArgumentsSchema = z
  .record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/), QueryPlanArgumentValueSchema)
  .refine((value) => Object.keys(value).length <= 50, "Dynamic Tool không được có quá 50 tham số.");

export type QueryPlanArguments = z.infer<typeof QueryPlanArgumentsSchema>;

const PLACEHOLDER_PATTERN = /^\{\{([a-zA-Z][a-zA-Z0-9_]*)\}\}$/;
const OMIT = Symbol("omit-query-plan-value");

/** Exact placeholders only; declaring a parameter without using it is not a binding. */
export function getQueryPlanParameterReferences(template: unknown): ReadonlySet<string> {
  const names = new Set<string>();
  const visit = (value: unknown) => {
    if (typeof value === "string") {
      const match = PLACEHOLDER_PATTERN.exec(value);
      if (match) names.add(match[1]);
    } else if (Array.isArray(value)) {
      value.forEach(visit);
    } else if (value && typeof value === "object") {
      Object.values(value).forEach(visit);
    }
  };
  visit(template);
  return names;
}

function coerceParameter(value: unknown, definition: z.infer<typeof ParameterDefinitionSchema>): unknown {
  if (value === null) return null;
  if (definition.type === "integer") {
    const numberValue = Number(value);
    if (!Number.isFinite(numberValue) || !Number.isInteger(numberValue)) {
      throw new ValidationError("Tham số QueryPlan phải là một số hợp lệ.");
    }
    return numberValue;
  }
  if (definition.type === "boolean") {
    if (typeof value === "boolean") return value;
    if (value === "true") return true;
    if (value === "false") return false;
    throw new ValidationError("Tham số QueryPlan phải là true hoặc false.");
  }
  return String(value);
}

function resolveTemplateValue(
  value: unknown,
  args: Record<string, unknown>,
  schema: QueryPlanParameters,
): unknown | typeof OMIT {
  if (typeof value === "string") {
    const match = PLACEHOLDER_PATTERN.exec(value);
    if (!match) {
      if (value.includes("{{") || value.includes("}}")) {
        throw new ValidationError("Placeholder QueryPlan phải chiếm toàn bộ giá trị, ví dụ {{status}}.");
      }
      return value;
    }
    const parameterName = match[1]!;
    const definition = schema.properties[parameterName];
    if (!definition) {
      throw new ValidationError(`QueryPlan sử dụng tham số chưa khai báo: ${parameterName}.`);
    }
    const supplied = args[parameterName];
    const rawValue = supplied ?? definition.default;
    // "Từ trước đến nay" means no period restriction, not a stored task period.
    if (parameterName === "period" && rawValue === "all_time") return OMIT;
    if (rawValue === undefined) {
      if (schema.required.includes(parameterName)) {
        throw new ValidationError(`Thiếu tham số bắt buộc: ${parameterName}.`);
      }
      return OMIT;
    }
    const resolved = coerceParameter(rawValue, definition);
    if (definition.enum && resolved !== null && !definition.enum.includes(String(resolved))) {
      throw new ValidationError(`Giá trị tham số ${parameterName} không nằm trong danh sách được phép.`);
    }
    return resolved;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => resolveTemplateValue(item, args, schema))
      .filter((item) => item !== OMIT);
  }
  if (value && typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      const resolved = resolveTemplateValue(child, args, schema);
      if (resolved !== OMIT) result[key] = resolved;
    }
    return result;
  }
  return value;
}

export function parseQueryPlanTemplateJson(value: unknown): Record<string, unknown> {
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new ValidationError("QueryPlan JSON không hợp lệ.");
    }
  }
  if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") {
    throw new ValidationError("QueryPlan phải là một JSON object.");
  }
  const template = parsed as Record<string, unknown>;
  if (typeof template.resource !== "string" || template.resource.includes("{{")) {
    throw new ValidationError("Resource của QueryPlan phải được khai báo cố định.");
  }
  if (template.action !== "read") {
    throw new ValidationError("Dynamic QueryPlan chỉ được phép thực hiện action read.");
  }
  return template;
}

export function parseQueryPlanParameters(value: unknown): QueryPlanParameters {
  let parsed = value;
  if (typeof value === "string" && value.trim()) {
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new ValidationError("Parameters JSON Schema không hợp lệ.");
    }
  }
  const result = QueryPlanParametersSchema.safeParse(parsed ?? {
    type: "object",
    properties: {},
    required: [],
  });
  if (!result.success) {
    throw new ValidationError(result.error.issues[0]?.message ?? "Parameters JSON Schema không hợp lệ.");
  }
  for (const requiredName of result.data.required) {
    if (!result.data.properties[requiredName]) {
      throw new ValidationError(`Tham số bắt buộc chưa được khai báo: ${requiredName}.`);
    }
  }
  return result.data;
}

export function parseQueryPlanArgumentsJson(value: unknown): QueryPlanArguments {
  if (typeof value !== "string" || !value.trim()) {
    throw new ValidationError("Cần runArgumentsJson để chạy Dynamic Tool cho yêu cầu hiện tại.");
  }
  if (value.length > 10_000) {
    throw new ValidationError("runArgumentsJson không được vượt quá 10.000 ký tự.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new ValidationError("runArgumentsJson phải là một JSON object hợp lệ.");
  }

  const result = QueryPlanArgumentsSchema.safeParse(parsed);
  if (!result.success) {
    throw new ValidationError(
      result.error.issues[0]?.message ?? "Tham số chạy Dynamic Tool không hợp lệ.",
    );
  }
  return result.data;
}

export function materializeReadQueryPlan(
  rawTemplate: unknown,
  rawParametersSchema: unknown,
  args: Record<string, unknown>,
): ReadQueryPlan {
  const template = parseQueryPlanTemplateJson(rawTemplate);
  const parameters = parseQueryPlanParameters(rawParametersSchema);
  const unknownArguments = Object.keys(args).filter((name) => !parameters.properties[name]);
  if (unknownArguments.length > 0) {
    throw new ValidationError(`Tham số Dynamic Tool chưa được khai báo: ${unknownArguments.join(", ")}.`);
  }
  const resolved = resolveTemplateValue(template, args, parameters);
  const parsed = ReadQueryPlanSchema.safeParse(resolved);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "QueryPlan sau khi gắn tham số không hợp lệ.");
  }
  return parsed.data;
}

export function buildSampleQueryPlanArguments(
  parameters: QueryPlanParameters,
): QueryPlanArguments {
  return Object.fromEntries(
    Object.entries(parameters.properties).map(([key, definition]) => {
      const fallback = definition.default ?? definition.enum?.[0] ?? (
        key === "period" ? "2000-01" : /date|day/i.test(key) ? "2000-01-01" :
          definition.type === "boolean" ? false :
            definition.type === "integer" ? 1 : "sample"
      );
      return [key, fallback];
    }),
  );
}

export function validateQueryPlanTemplate(
  rawTemplate: unknown,
  rawParametersSchema: unknown,
): { template: Record<string, unknown>; parameters: QueryPlanParameters; domain: string } {
  const template = parseQueryPlanTemplateJson(rawTemplate);
  const parameters = parseQueryPlanParameters(rawParametersSchema);
  const sampleArgs = buildSampleQueryPlanArguments(parameters);
  materializeReadQueryPlan(template, parameters, sampleArgs);
  return {
    template,
    parameters,
    domain: getQueryPlanDomain(template.resource),
  };
}

export function toInputJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}
