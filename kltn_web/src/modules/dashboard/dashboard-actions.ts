"use server";

import { getActor } from "@/lib/actor";
import { assertResourcePermission } from "@/lib/access-policy";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { ForbiddenError, NotFoundError, toUserMessage, ValidationError } from "@/lib/errors";
import { buildAiAccessContext } from "../ai/permissions";
import { ReadQueryPlanSchema } from "../ai/query-plan";
import {
  getPublishedDashboards,
  getDashboardBySlug,
  loadDashboardWithData,
} from "./dashboard-service";
import type { DashboardConfig, DashboardDataPayload } from "./types";
import type { WidgetDataResult } from "./types";
import { z } from "zod";
import { dashboardFilterValuesSchema, dashboardRowSelectionSchema, dashboardRuntimeFilters, executeTableWidget, resolveDashboardTableQuery, type DashboardTableRequest } from "./table-service";
import { buildDrillDownTable, detailSelectionSchema } from "./drill-down";
import type { DashboardRowSelection, DetailSelection } from "./detail-links";
import type { TableWidgetConfig } from "./types";

export async function getDashboardDetailsAction(slug: string, widgetId: string, input: DashboardTableRequest = {}, globalFilters: Record<string, unknown> = {}, selection: DetailSelection = {}, row?: DashboardRowSelection): Promise<DashboardActionResult<{ widget: TableWidgetConfig; result: WidgetDataResult; series: Array<{ key: string; name: string }> }>> {
  try {
    z.string().min(1).max(200).parse(slug); z.string().min(1).max(64).parse(widgetId);
    const actor = await getActor();
    if (!actor) throw new ForbiddenError("Vui lòng đăng nhập.");
    const access = await buildAiAccessContext(actor);
    const dashboard = await getDashboardBySlug(slug, access);
    const source = dashboard?.widgets.find((widget) => widget.id === widgetId);
    if (!dashboard || !source) throw new ValidationError("Không tìm thấy widget.");
    const values = dashboardRuntimeFilters(dashboard.filters, globalFilters);
    const parsed = detailSelectionSchema.parse(selection);
    const selectedRow = row === undefined ? undefined : dashboardRowSelectionSchema.parse(row);
    const originalTable = selectedRow && !selectedRow.fromDetails && source.type === "table" ? source : undefined;
    let detailSource = source;
    if (parsed.tableFilters && !originalTable) {
      if (source.type !== "table") throw new ValidationError("Widget này không hỗ trợ bộ lọc của bảng nguồn.");
      const { input: filteredPlan } = await resolveDashboardTableQuery(source, values, access, parsed.tableFilters);
      detailSource = { ...source, queryPlan: ReadQueryPlanSchema.parse(filteredPlan), parametersSchema: undefined };
    }
    const detail = originalTable ? { widget: originalTable, series: [] } : buildDrillDownTable(detailSource, values, parsed);
    const result = await executeTableWidget(detail.widget, originalTable ? values : {}, access, selectedRow?.table ?? input);
    if (!selectedRow) return { success: true, data: { ...detail, result } };

    const index = result.rowTargets?.findIndex((target) => target?.key === selectedRow.key) ?? -1;
    if (!result.success || index < 0 || !Array.isArray(result.data)) {
      throw new NotFoundError("Dòng dữ liệu không còn trên trang này hoặc ngoài phạm vi được xem. Hãy quay lại bảng và mở lại dòng đó.");
    }
    const { widget } = detail;
    return { success: true, data: { series: [],
      widget: { ...widget, displayConfig: { ...widget.displayConfig, columnPicker: false } },
      result: { widgetId: widget.id, success: true, data: [result.data[index]], rowCount: 1, columns: result.columns },
    } };
  } catch (error) { return { success: false, error: toUserMessage(error) }; }
}

export async function getDashboardTableAction(
  slug: string, widgetId: string, input: DashboardTableRequest, globalFilters: Record<string, unknown> = {},
): Promise<DashboardActionResult<WidgetDataResult>> {
  try {
    z.string().trim().min(1).max(200).parse(slug);
    z.string().trim().min(1).max(64).parse(widgetId);
    const actor = await getActor();
    if (!actor) throw new ForbiddenError("Vui lòng đăng nhập.");
    const access = await buildAiAccessContext(actor);
    const dashboard = await getDashboardBySlug(slug, access);
    if (!dashboard) throw new ValidationError("Không tìm thấy Dashboard.");
    const widget = dashboard.widgets.find((item) => item.id === widgetId);
    if (!widget || widget.type !== "table") throw new ValidationError("Không tìm thấy bảng trong Dashboard.");
    const filters = dashboardRuntimeFilters(dashboard.filters, dashboardFilterValuesSchema.parse(globalFilters));
    return { success: true, data: await executeTableWidget(widget, filters, access, input) };
  } catch (error) { return { success: false, error: toUserMessage(error) }; }
}

export type DashboardActionResult<T> =
  | { success: true; data: T; message?: string }
  | { success: false; error: string };

/**
 * Lấy danh sách toàn bộ các bảng điều khiển người dùng có quyền xem.
 */
export async function listDashboardsAction(): Promise<
  DashboardActionResult<DashboardConfig[]>
> {
  try {
    const actor = await getActor();
    if (!actor) throw new ForbiddenError("Vui lòng đăng nhập.");

    const access = await buildAiAccessContext(actor);
    const items = await getPublishedDashboards(access);

    return { success: true, data: items };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/**
 * Nạp chi tiết Dashboard và thực thi toàn bộ query dữ liệu các widget.
 */
export async function getDashboardDataAction(
  slug: string,
  filterParams: Record<string, unknown> = {},
): Promise<DashboardActionResult<DashboardDataPayload>> {
  try {
    const actor = await getActor();
    if (!actor) throw new ForbiddenError("Vui lòng đăng nhập.");

    const access = await buildAiAccessContext(actor);
    const payload = await loadDashboardWithData(slug, filterParams, access);

    return { success: true, data: payload };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/**
 * Đánh dấu yêu thích / ghim Dashboard.
 */
export async function toggleFavoriteDashboardAction(
  id: string,
  isFavorite: boolean,
): Promise<DashboardActionResult<{ id: string; isFavorite: boolean }>> {
  try {
    const actor = await getActor();
    if (!actor) throw new ForbiddenError("Vui lòng đăng nhập.");
    const access = await buildAiAccessContext(actor);
    if (access.role !== "CEO") {
      throw new ForbiddenError("Chỉ Quản trị viên được cập nhật bảng điều khiển động.");
    }
    assertResourcePermission(access, "dashboard", "update");

    const updated = await prisma.aiDynamicDashboard.update({
      where: { id },
      data: { isFavorite },
    });

    return {
      success: true,
      data: { id: updated.id, isFavorite: updated.isFavorite },
      message: isFavorite
        ? `Đã ghim bảng điều khiển [${updated.title}] vào mục Yêu thích.`
        : `Đã bỏ ghim [${updated.title}].`,
    };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

/**
 * Xóa một Dashboard động.
 */
export async function deleteDashboardAction(
  idOrSlug: string,
): Promise<DashboardActionResult<{ id: string }>> {
  try {
    const actor = await getActor();
    if (!actor) throw new ForbiddenError("Vui lòng đăng nhập.");
    const access = await buildAiAccessContext(actor);
    if (access.role !== "CEO") {
      throw new ForbiddenError("Chỉ Quản trị viên được xóa bảng điều khiển động.");
    }
    assertResourcePermission(access, "dashboard", "delete");

    const existing = await prisma.aiDynamicDashboard.findFirst({
      where: {
        OR: [{ id: idOrSlug }, { slug: idOrSlug }],
      },
    });
    if (!existing) {
      throw new ValidationError("Không tìm thấy bảng điều khiển chỉ định.");
    }

    await prisma.aiDynamicDashboard.delete({ where: { id: existing.id } });

    await audit({
      userId: actor.userId,
      action: "dashboard.delete",
      entityType: "AiDynamicDashboard",
      entityId: existing.id,
      detail: JSON.stringify({ slug: existing.slug, title: existing.title }),
    });

    return {
      success: true,
      data: { id: existing.id },
      message: `Đã xóa bảng điều khiển [${existing.title}] thành công.`,
    };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}
