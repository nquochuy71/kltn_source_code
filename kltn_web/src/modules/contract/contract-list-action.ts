"use server";

import { getActor } from "@/lib/actor";
import { runSafe } from "@/lib/action";
import { ForbiddenError } from "@/lib/errors";
import { getUserEffectivePermissions, requirePermission } from "@/lib/rbac";
import { daysUntil } from "@/lib/format";
import { parsePage, pageCount } from "@/lib/pagination";
import { listContracts, listUpcomingReviews } from "./service";
import { isAddendumParentAt } from "./lifecycle";
import { buildContractForest } from "./tree-util";
import { contractListQuery } from "./contract-list-query";

export async function getContractListAction(query: unknown) {
  return runSafe(async () => {
    const actor = await getActor();
    if (!actor) throw new ForbiddenError("Vui lòng đăng nhập.");
    await requirePermission(actor.userId, actor.role, "contracts.view");
    const sp = contractListQuery.parse(query);
    const { role } = actor;
    const isManager = role === "CEO" || role === "MANAGER";

    const [rows, upcoming, permissions] = await Promise.all([
      listContracts(actor, { q: sp.q, status: sp.status, contractType: sp.type }),
      isManager ? listUpcomingReviews(actor, 30) : Promise.resolve([]),
      getUserEffectivePermissions(actor.userId),
    ]);

    const now = new Date();
    const forest = buildContractForest(rows, { rootCode: (c) => c.customer?.fileCode });
    const { page: requestedPage, size } = parsePage(sp);
    const page = Math.min(requestedPage, pageCount(forest.length, size));
    const visibleContracts = forest.slice((page - 1) * size, page * size).map(({ node, depth }) => ({
      node, depth, addendumEligible: isAddendumParentAt(node, now),
    }));

    // Expiration milestones statistics
    const activeOrDraftContracts = rows.filter(
      (c) => c.expireAt && c.status !== "TERMINATED" && c.status !== "RENEWED"
    );

    const countOverdue = activeOrDraftContracts.filter((c) => {
      const dd = daysUntil(c.expireAt);
      return dd != null && dd < 0;
    }).length;

    const count1Day = activeOrDraftContracts.filter((c) => {
      const dd = daysUntil(c.expireAt);
      return dd != null && dd >= 0 && dd <= 1;
    }).length;

    const count10Days = activeOrDraftContracts.filter((c) => {
      const dd = daysUntil(c.expireAt);
      return dd != null && dd > 1 && dd <= 10;
    }).length;

    const count30Days = activeOrDraftContracts.filter((c) => {
      const dd = daysUntil(c.expireAt);
      return dd != null && dd > 10 && dd <= 30;
    }).length;

    return { contractCount: rows.length, total: forest.length, visibleContracts, upcoming, permissions, countOverdue, count1Day, count10Days, count30Days, page, size };
  });
}
