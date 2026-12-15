import { z } from "zod";
import { ValidationError } from "@/lib/errors";

export const optionalText = z.preprocess(
  (value) => value === null || value === "" ? undefined : value,
  z.string().trim().max(200).optional(),
);

export const optionalBoolean = z.preprocess(
  (value) => value === null || value === "" ? undefined : value,
  z.boolean().optional(),
);

export const QueryPlanAggregateSchema = z.object({
  operation: z.enum(["count", "sum", "average", "groupBy"]),
  field: z.string().trim().min(1).max(100).optional(),
}).superRefine((aggregate, context) => {
  if (aggregate.operation !== "count" && !aggregate.field) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Phép ${aggregate.operation} bắt buộc phải có field.`,
      path: ["field"],
    });
  }
});

export type QueryPlanAggregate = z.infer<typeof QueryPlanAggregateSchema>;

export type QueryPlanAggregateResult =
  | { operation: "count"; value: number }
  | { operation: "sum" | "average"; field: string; value: number | null }
  | {
    operation: "groupBy";
    field: string;
    groups: Array<{ key: string | boolean | null; value: number; label?: string }>;
  };

export const AI_AGGREGATE_FIELDS = {
  customer: { numeric: [], groupBy: ["customerType", "serviceStatus"] },
  task: { numeric: [], groupBy: ["status", "type", "period", "workerId", "assigneeId", "executorId"] },
  contract: {
    numeric: ["netFee", "vatFee", "grossFee"],
    groupBy: ["status", "contractType", "serviceType"],
  },
  invoice: {
    numeric: ["amount", "paidAmount", "remainingAmount"],
    groupBy: ["status", "period"],
  },
  payment: {
    numeric: ["amount"],
    groupBy: ["kind", "period"],
  },
  employee: { numeric: [], groupBy: ["role", "active", "departmentId"] },
  attendance: { numeric: [], groupBy: ["status", "departmentId", "workMode"] },
  leave_request: { numeric: ["daysCount"], groupBy: ["status", "leaveType"] },
  remote_work_request: { numeric: [], groupBy: ["status"] },
  lead: { numeric: ["value"], groupBy: ["status", "source", "assigneeId"] },
  contact: { numeric: [], groupBy: ["isPrimary", "department"] },
  customer_onboarding: { numeric: [], groupBy: ["onboardingStatus"] },
  service_catalog: {
    numeric: ["basePrice"],
    groupBy: ["category", "serviceType", "taxPeriodType", "active"],
  },
  customer_service: {
    numeric: ["negotiatedPrice"],
    groupBy: ["status", "billingCycle", "workFrequency", "active", "serviceCatalogId"],
  },
  contract_service_item: {
    numeric: ["unitPrice", "amount"],
    groupBy: ["unit", "period", "serviceCatalogId"],
  },
  task_checklist: { numeric: [], groupBy: ["done", "isRequired"] },
  task_template: {
    numeric: ["benchmarkHours"],
    groupBy: ["groupCode", "active", "isGate", "requiresReview", "categoryId", "stageId"],
  },
  task_revert: { numeric: [], groupBy: ["revertedById"] },
} as const;

export function describeAggregateCapabilities(): string {
  return Object.entries(AI_AGGREGATE_FIELDS)
    .map(([resource, fields]) => {
      const operations = [
        "count",
        ...(fields.numeric.length > 0 ? [`sum/average: ${fields.numeric.join(", ")}`] : []),
        `groupBy: ${fields.groupBy.join(", ")}`,
      ];
      return `${resource} (${operations.join("; ")})`;
    })
    .join("; ");
}

export const readBaseFields = {
  action: z.literal("read"),
  aggregate: QueryPlanAggregateSchema.optional(),
  search: optionalText,
  orderDirection: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["asc", "desc"]).default("desc"),
  ),
  limit: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.coerce.number().int().min(1).max(100).default(25),
  ),
  offset: z.coerce.number().int().min(0).max(1_000_000).optional(),
  groupSort: z.enum(["key", "label", "value"]).optional(),
};

/** A unique tie-breaker prevents repeated/missing rows on consecutive dashboard pages. */
export function queryPageArgs<T>(plan: { offset?: number }, orderBy: T): {
  skip?: number;
  orderBy: T | Array<T | { id: "asc" }>;
} {
  return plan.offset === undefined ? { orderBy } : {
    skip: plan.offset,
    orderBy: [orderBy, { id: "asc" as const }],
  };
}

export type QueryPlanResult = {
  resource: string;
  action: "read";
  scopeApplied: true;
  total: number;
  paginationTotal?: number;
  rowCount: number;
  results: unknown[];
  aggregate?: QueryPlanAggregateResult;
  breakdown?: {
    field: string;
    groups: Array<{ key: string | boolean | null; value: number }>;
  };
};

export function assertAggregateField(
  aggregate: QueryPlanAggregate | undefined,
  fields: {
    numeric?: readonly string[];
    groupBy?: readonly string[];
  },
): void {
  if (!aggregate || aggregate.operation === "count") return;
  const allowed = aggregate.operation === "groupBy"
    ? fields.groupBy ?? []
    : fields.numeric ?? [];
  if (!aggregate.field || !allowed.includes(aggregate.field)) {
    throw new ValidationError(
      `Trường ${aggregate.field ?? "(trống)"} không hỗ trợ phép ${aggregate.operation}.`,
    );
  }
}

export function countAggregateResult(resource: string, total: number): QueryPlanResult {
  return {
    resource,
    action: "read",
    scopeApplied: true,
    total,
    rowCount: 0,
    results: [],
    aggregate: { operation: "count", value: total },
  };
}

export function scalarAggregateResult(
  resource: string,
  total: number,
  operation: "sum" | "average",
  field: string,
  value: bigint | number | null,
): QueryPlanResult {
  return {
    resource,
    action: "read",
    scopeApplied: true,
    total,
    rowCount: 0,
    results: [],
    aggregate: {
      operation,
      field,
      value: value === null ? null : Number(value),
    },
  };
}

export function groupAggregateResult(
  resource: string,
  total: number,
  field: string,
  groups: Array<{ key: string | boolean | null; value: number; label?: string }>,
): QueryPlanResult {
  return {
    resource,
    action: "read",
    scopeApplied: true,
    total,
    rowCount: 0,
    results: [],
    aggregate: { operation: "groupBy", field, groups },
  };
}
