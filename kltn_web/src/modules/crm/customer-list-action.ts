"use server";

import { getActor } from "@/lib/actor";
import { runSafe } from "@/lib/action";
import { ForbiddenError } from "@/lib/errors";
import { canEditCustomer, getCustomerScopeWhere, canViewAllCustomers, getSubordinateUserIds, requirePermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { parsePage, pageCount } from "@/lib/pagination";
import type { Prisma } from "@prisma/client";
import { customerListQuery } from "./customer-list-query";

function orderByFor(sort: string, dir: Prisma.SortOrder): Prisma.CustomerOrderByWithRelationInput {
  switch (sort) {
    case "name": return { name: dir };
    case "taxCode": return { taxCode: dir };
    case "serviceStatus": return { serviceStatus: dir };
    case "assignee": return { assignee: { name: dir } };
    default: return { fileCode: { sort: dir, nulls: "last" } };
  }
}

export async function getCustomerListAction(query: unknown) {
  return runSafe(async () => {
    const actor = await getActor();
    if (!actor) throw new ForbiddenError("Vui lòng đăng nhập.");
    await requirePermission(actor.userId, actor.role, "crm.view");
    const sp = customerListQuery.parse(query);
    const canEdit = canEditCustomer(actor.role);

    const [canViewAll, subordinates] = await Promise.all([
      canViewAllCustomers(actor.userId, actor.role),
      getSubordinateUserIds(actor.userId),
    ]);
    const hasSubordinates = subordinates.length > 0;

    const where = await getCustomerScopeWhere(actor, sp.scope);

    if (sp.q) {
      where.AND = [{
        OR: [
          { name: { contains: sp.q, mode: "insensitive" } },
          { taxCode: { contains: sp.q } },
          { fileCode: { contains: sp.q, mode: "insensitive" } },
        ],
      }];
    }
    if (sp.status) where.serviceStatus = sp.status;
    if (sp.assignee) where.assigneeId = sp.assignee;
    if (sp.review === "1") where.needsReview = true;

    const sortKey = sp.sort ?? "fileCode";
    const dir: Prisma.SortOrder = sp.dir === "desc" ? "desc" : sp.dir === "asc" ? "asc" : sortKey === "fileCode" ? "desc" : "asc";

    const { page: requestedPage, size } = parsePage(sp);
    const total = await prisma.customer.count({ where });
    const page = Math.min(requestedPage, pageCount(total, size));
    const skip = (page - 1) * size;
    const [customers, assignees] = await Promise.all([
      prisma.customer.findMany({
        where,
        orderBy: [orderByFor(sortKey, dir), { id: "desc" }],
        skip,
        take: size,
        select: {
          id: true,
          fileCode: true,
          name: true,
          taxCode: true,
          identityCard: true,
          serviceStatus: true,
          customerType: true,
          needsReview: true,
          createdAt: true,
          assignee: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              department: { select: { name: true } },
              position: { select: { name: true } },
              employeeProfile: { select: { position: true, avatarKey: true } },
            },
          },
          manager: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              department: { select: { name: true } },
              position: { select: { name: true } },
              employeeProfile: { select: { position: true, avatarKey: true } },
            },
          },
          _count: { select: { contracts: true, tasks: true, recurringServices: true } },
        },
      }),
      prisma.user.findMany({
        where: { deletedAt: null },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
    ]);

    return { customers, assignees, userId: actor.userId, canEdit, canViewAll, hasSubordinates, sortKey, dir, page, size, total };
  });
}
