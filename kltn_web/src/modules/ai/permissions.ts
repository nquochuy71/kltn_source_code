import type { Role } from "@prisma/client";
import { buildPolicySubject, type PolicySubject } from "@/lib/access-policy";
import { ForbiddenError } from "@/lib/errors";
import type { Actor } from "@/lib/actor";
import type { AiDomain } from "./schema";

const DOMAIN_PERMISSION_REQUIREMENTS = {
  sales: ["ai.sales", "sales.view"],
  crm: ["ai.crm", "crm.view"],
  contracts: ["ai.contracts", "contracts.view"],
  tasks: ["ai.tasks", "tasks.view"],
  finance: ["ai.finance", "finance.view"],
  hr: ["ai.hr", "hr.view"],
} as const;

export const AI_DATA_DOMAINS = Object.keys(
  DOMAIN_PERMISSION_REQUIREMENTS,
) as Array<keyof typeof DOMAIN_PERMISSION_REQUIREMENTS>;

export type AiAccessContext = PolicySubject & {
  allowedDomains: ReadonlySet<AiDomain>;
};

export function deriveAllowedAiDomains(
  role: Role,
  permissionKeys: Iterable<string>,
): Set<AiDomain> {
  if (role === "CEO") {
    return new Set<AiDomain>(["system", "knowledge", ...AI_DATA_DOMAINS]);
  }

  const permissions = new Set(permissionKeys);
  const domains = new Set<AiDomain>(["system", "knowledge"]);

  for (const domain of AI_DATA_DOMAINS) {
    const requirements = DOMAIN_PERMISSION_REQUIREMENTS[domain];
    if (requirements.every((permission) => permissions.has(permission))) {
      domains.add(domain);
    }
  }

  return domains;
}

export async function buildAiAccessContext(actor: Actor): Promise<AiAccessContext> {
  const subject = await buildPolicySubject(actor.userId);
  if (subject.role !== "CEO" && !subject.permissions.has("ai.chat")) {
    throw new ForbiddenError("Bạn không có quyền sử dụng Trợ lý AI.");
  }

  return {
    ...subject,
    allowedDomains: deriveAllowedAiDomains(subject.role, subject.permissions),
  };
}

export function assertAiDomainAccess(
  context: AiAccessContext,
  domain: AiDomain,
): void {
  if (!context.allowedDomains.has(domain)) {
    throw new ForbiddenError("Bạn không có quyền hỏi AI về phân hệ này.");
  }
}
