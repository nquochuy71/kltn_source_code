import "server-only";
import type { Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { leadScope, requireLeadAccess } from "./access";

export async function getSalesLeadDetail(leadId: string, actor: { id: string; role: Role }) {
  const parsed = z.string().trim().min(1).max(191).safeParse(leadId);
  if (!parsed.success) return null;
  await requireLeadAccess(actor.id, actor.role, "sales.view");
  const lead = await prisma.lead.findFirst({
    where: { AND: [{ id: parsed.data }, await leadScope(actor.id, actor.role)] },
    include: {
      assignee: { select: { id: true, name: true, email: true } },
      items: true,
      linkedCustomer: { select: { id: true, fileCode: true, name: true, serviceStatus: true, onboardingStatus: true } },
    },
  });
  if (!lead) return null;
  return {
    ...lead, value: Number(lead.value),
    items: lead.items.map((item) => ({ ...item, unitPrice: Number(item.unitPrice), amount: Number(item.amount) })),
  };
}
