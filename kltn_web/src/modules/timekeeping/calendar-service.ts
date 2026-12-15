import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { getWorkingDates, resolveWorkDate } from "./work-calendar";

type CalendarClient = Pick<Prisma.TransactionClient, "timekeepingSetting" | "workCalendarException">;

export async function loadCalendarContext(startDate: string, endDate: string, client: CalendarClient = prisma) {
  const [settings, exceptions] = await Promise.all([
    client.timekeepingSetting.findMany({
      where: {
        isActive: true,
        effectiveDate: { lte: new Date(`${endDate}T23:59:59.999Z`) },
      },
      select: { effectiveDate: true, workingDays: true, isActive: true },
      orderBy: { effectiveDate: "desc" },
    }),
    client.workCalendarException.findMany({
      where: {
        date: { lte: endDate },
        OR: [{ endDate: { gte: startDate } }, { endDate: null, date: { gte: startDate } }],
      },
      select: { date: true, endDate: true, name: true, type: true, isPaid: true, workCredit: true },
      orderBy: { date: "asc" },
    }),
  ]);
  return { settings, exceptions };
}

export async function resolveDatabaseWorkDate(date: string, client: CalendarClient = prisma) {
  const context = await loadCalendarContext(date, date, client);
  return resolveWorkDate(date, context.settings, context.exceptions);
}

export async function getDatabaseWorkingDates(startDate: string, endDate: string, client: CalendarClient = prisma) {
  const context = await loadCalendarContext(startDate, endDate, client);
  return getWorkingDates(startDate, endDate, context.settings, context.exceptions);
}
