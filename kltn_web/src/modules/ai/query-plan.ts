import { z } from "zod";
import {
  assertResourcePermission,
} from "@/lib/access-policy";
import { ValidationError } from "@/lib/errors";
import type { AiDomain } from "./schema";
import { assertAiDomainAccess, type AiAccessContext } from "./permissions";
import {
  AI_READ_QUERY_SCHEMAS,
  getAiReadResourceDefinition,
} from "./resource-registry";
import type { QueryPlanResult } from "./query-readers/shared";

export const ReadQueryPlanSchema = z.discriminatedUnion("resource", [
  ...AI_READ_QUERY_SCHEMAS,
]);

export type ReadQueryPlan = z.infer<typeof ReadQueryPlanSchema>;

export function getQueryPlanDomain(resource: unknown): AiDomain {
  return getAiReadResourceDefinition(resource)?.domain ?? "system";
}

export async function executeReadQueryPlan(
  rawPlan: Record<string, unknown>,
  access: AiAccessContext,
): Promise<QueryPlanResult> {
  const parsed = ReadQueryPlanSchema.safeParse(rawPlan);
  if (!parsed.success) {
    throw new ValidationError("QueryPlan đọc dữ liệu không hợp lệ.");
  }
  const plan = parsed.data;
  const definition = getAiReadResourceDefinition(plan.resource);
  if (!definition) {
    throw new ValidationError("Resource QueryPlan không được đăng ký.");
  }

  assertAiDomainAccess(access, definition.domain);
  assertResourcePermission(access, definition.policyResource, "read");

  const result = await definition.execute(plan, access);
  if (plan.offset !== undefined && result.aggregate?.operation === "groupBy") {
    const groups = [...result.aggregate.groups];
    if (plan.groupSort || !(plan.resource === "task" && ["workerId", "assigneeId", "executorId"].includes(result.aggregate.field))) {
      groups.sort((left, right) => {
        const leftValue = plan.groupSort === "label" ? left.label ?? left.key : left[plan.groupSort ?? "key"];
        const rightValue = plan.groupSort === "label" ? right.label ?? right.key : right[plan.groupSort ?? "key"];
        const compared = plan.groupSort === "value" ? left.value - right.value
          : String(leftValue ?? "").localeCompare(String(rightValue ?? ""), "vi");
        return compared * (plan.orderDirection === "asc" ? 1 : -1) || String(left.key ?? "").localeCompare(String(right.key ?? ""), "vi");
      });
    }
    const page = groups.slice(plan.offset, plan.offset + plan.limit);
    return { ...result, paginationTotal: groups.length, aggregate: { ...result.aggregate, groups: page } };
  }
  return result;
}
