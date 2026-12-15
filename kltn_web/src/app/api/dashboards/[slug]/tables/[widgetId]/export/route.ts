import { z } from "zod";
import { getActor } from "@/lib/actor";
import { audit } from "@/lib/audit";
import { AppError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { buildAiAccessContext } from "@/modules/ai/permissions";
import { AI_EXPORT_CONTENT_TYPES } from "@/modules/ai/export-format";
import { getDashboardBySlug } from "@/modules/dashboard/dashboard-service";
import { renderDashboardTableExcel, renderDashboardTablePdf } from "@/modules/dashboard/table-export";
import { dashboardRuntimeFilters, dashboardTableExportRequestSchema, executeTableWidget } from "@/modules/dashboard/table-service";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ slug: string; widgetId: string }> }) {
  try {
    const actor = await getActor();
    if (!actor) throw new ForbiddenError("Vui lòng đăng nhập.");
    const target = z.object({ slug: z.string().min(1).max(200), widgetId: z.string().min(1).max(64) }).parse(await params);
    const text = await request.text();
    if (text.length > 20_000) throw new ValidationError("Yêu cầu xuất tệp quá lớn.");
    const input = dashboardTableExportRequestSchema.parse(JSON.parse(text));
    const access = await buildAiAccessContext(actor);
    const dashboard = await getDashboardBySlug(target.slug, access);
    const widget = dashboard?.widgets.find((item) => item.id === target.widgetId);
    if (!dashboard || widget?.type !== "table") throw new NotFoundError("Không tìm thấy bảng trong Dashboard.");
    const filters = dashboardRuntimeFilters(dashboard.filters, input.globalFilters);
    const result = await executeTableWidget(widget, filters, access, { filters: input.filters, sort: input.sort, columns: input.columns }, input.format === "pdf" ? "pdf" : "export", request.signal);
    request.signal.throwIfAborted();
    const exportWidget = { ...widget, displayConfig: { ...widget.displayConfig, columns: result.columns ?? widget.displayConfig.columns } };
    const buffer = input.format === "pdf" ? await renderDashboardTablePdf(exportWidget, result.data) : renderDashboardTableExcel(exportWidget, result.data);
    request.signal.throwIfAborted();
    if (buffer.length > 20 * 1024 * 1024) throw new ValidationError("Tệp vượt quá 20 MB. Hãy thu hẹp bộ lọc.");
    await audit({ userId: actor.userId, action: "dashboard.table.export", entityType: "AiDynamicDashboard", entityId: dashboard.id,
      detail: JSON.stringify({ widgetId: widget.id, format: input.format, rowCount: result.rowCount, filters: result.filterValues, sort: input.sort, columns: result.columns?.map((column) => column.key) }) });
    const name = widget.title.replace(/[\\/:*?"<>|]/g, " ").trim() || "Dashboard";
    return new Response(new Uint8Array(buffer), { headers: {
      "Content-Type": AI_EXPORT_CONTENT_TYPES[input.format],
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`${name}.${input.format}`)}`,
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    if (error instanceof AppError) return Response.json({ message: error.userMessage }, { status: error.httpStatus });
    if (error instanceof z.ZodError || error instanceof SyntaxError) return Response.json({ message: "Yêu cầu xuất tệp không hợp lệ." }, { status: 422 });
    return Response.json({ message: "Không thể xuất tệp. Vui lòng thử lại." }, { status: 500 });
  }
}
