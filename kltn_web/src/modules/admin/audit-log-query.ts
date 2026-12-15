import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { auditFallback, auditModules, auditRules, formatAuditLogForDisplay } from "@/lib/audit-catalog";

export const auditKinds = {
  NON_TELEMETRY: "Nghiệp vụ và bảo mật", ALL: "Tất cả loại",
  BUSINESS: "Nghiệp vụ", SECURITY: "Bảo mật", TELEMETRY: "Telemetry",
} as const;

const stringParam = (value: unknown) => typeof value === "string" ? value : undefined;
const integer = (fallback: number, max: number) => z.preprocess(stringParam,
  z.coerce.number().int().min(1).max(max).catch(fallback));
const date = z.iso.date().refine((value) => value >= "1000-01-01").catch("");
const filterSchema = z.object({
  kind: z.enum(auditKindsToKeys()).catch("NON_TELEMETRY"),
  module: z.enum(["ALL", ...Object.keys(auditModules) as Array<keyof typeof auditModules>]).catch("ALL"),
  userId: z.string().max(128).catch(""),
  q: z.string().trim().max(120).catch(""),
  from: date,
  to: date,
  page: integer(1, 1000000),
  pageSize: integer(DEFAULT_PAGE_SIZE, 100),
});

function auditKindsToKeys() {
  return Object.keys(auditKinds) as Array<keyof typeof auditKinds>;
}

export type AuditFilters = z.infer<typeof filterSchema>;

export function parseAuditFilters(input: Record<string, unknown>) {
  return filterSchema.parse(input);
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

function actionWhere(filters: AuditFilters): Prisma.AuditLogWhereInput {
  if (filters.kind === "ALL" && filters.module === "ALL") return {};
  const matches = ({ kind, module }: { kind: string; module: string }) =>
    (filters.module === "ALL" || filters.module === module)
    && (filters.kind === "ALL" || filters.kind === kind || (filters.kind === "NON_TELEMETRY" && kind !== "TELEMETRY"));
  const matchFallback = matches(auditFallback);
  const exceptions: Prisma.AuditLogWhereInput[] = [];
  const asWhere = (rule: typeof auditRules[number]): Prisma.AuditLogWhereInput =>
    ({ action: rule.prefix ? { startsWith: escapeLike(rule.key) } : rule.key });

  auditRules.forEach((rule, index) => {
    if (matches(rule) === matchFallback) return;
    const earlierMatches = rule.prefix ? auditRules.slice(0, index)
      .filter((earlier) => earlier.key.startsWith(rule.key)).map(asWhere) : [];
    exceptions.push(earlierMatches.length ? { ...asWhere(rule), NOT: earlierMatches } : asWhere(rule));
  });

  if (!exceptions.length) return matchFallback ? {} : { id: { in: [] } };
  return matchFallback ? { NOT: { OR: exceptions } } : { OR: exceptions };
}

export function buildAuditWhere(filters: AuditFilters): Prisma.AuditLogWhereInput {
  const from = filters.from ? new Date(filters.from + "T00:00:00+07:00") : undefined;
  const to = filters.to ? new Date(filters.to + "T00:00:00+07:00") : undefined;
  if (to) to.setUTCDate(to.getUTCDate() + 1);
  const search = { contains: escapeLike(filters.q), mode: "insensitive" as const };
  return {
    AND: [
      actionWhere(filters),
      ...(filters.q ? [{ OR: [{ action: search }, { entityType: search }, { entityId: search }] }] : []),
    ],
    userId: filters.userId === "__NO_ACTOR__" ? null : filters.userId || undefined,
    createdAt: from || to ? { gte: from, lt: to } : undefined,
  };
}

// Called after the admin page checks admin.audit.view. Return only display-safe fields.
export async function readAuditPage(filters: AuditFilters) {
  const where = buildAuditWhere(filters);
  const { logs, total, page, users } = await prisma.$transaction(async (tx) => {
    const total = await tx.auditLog.count({ where });
    const page = Math.min(filters.page, Math.max(1, Math.ceil(total / filters.pageSize)));
    const logs = await tx.auditLog.findMany({
      where, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * filters.pageSize, take: filters.pageSize,
      select: {
        id: true, action: true, detail: true, createdAt: true, userId: true, ipAddress: true,
        entityId: true, entityType: true, user: { select: { name: true } },
      },
    });
    const users = await tx.user.findMany({
      where: { auditLogs: { some: {} } }, orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, name: true },
    });
    return { logs, total, page, users };
  }, { isolationLevel: "RepeatableRead" });
  return {
    filters: { ...filters, page }, total, users,
    logs: logs.map(({ detail, createdAt, ...row }) => ({
      ...row, createdAt: createdAt.toISOString(),
      ...formatAuditLogForDisplay({ action: row.action, detail }),
    })),
  };
}

export type AuditPageData = Awaited<ReturnType<typeof readAuditPage>>;
