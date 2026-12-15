import type { CalendarScope, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

export async function calendarNotificationRecipientIds(
  event: { scope: CalendarScope; departmentId: string | null; ownerId: string },
  kind: "created" | "reminder",
  db: Pick<Prisma.TransactionClient, "user"> = prisma,
): Promise<string[]> {
  if (kind === "created" && event.scope === "PERSONAL") return [];

  let scope: Prisma.UserWhereInput = {};
  if (event.scope === "PERSONAL") scope = { id: event.ownerId };
  if (event.scope === "DEPARTMENT") {
    scope = kind === "reminder"
      ? { OR: [{ role: "CEO" }, ...(event.departmentId ? [{ departmentId: event.departmentId }] : [])] }
      : { departmentId: event.departmentId ?? undefined };
    if (kind === "created" && !event.departmentId) return [];
  }
  const users = await db.user.findMany({
    where: { ...scope, active: true, deletedAt: null },
    select: { id: true },
  });
  return users.map(user => user.id);
}
