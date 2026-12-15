import { getActor } from "@/lib/actor";
import { AppError } from "@/lib/errors";
import { loadManagerDashboard } from "@/modules/ops/manager-dashboard/service";
import { exportManagerDashboard } from "@/modules/ops/manager-dashboard/excel-export";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const actor = await getActor();
  if (!actor) return Response.json({ error: "Vui lòng đăng nhập." }, { status: 401 });
  try {
    const data = await loadManagerDashboard(actor, Object.fromEntries(new URL(request.url).searchParams));
    const workbook = exportManagerDashboard(data);
    return new Response(workbook, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="dashboard-cong-viec-${data.filters.mode === "month" ? data.filters.period : "bao-cao"}.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return Response.json({ error: error instanceof AppError ? error.userMessage : "Không thể xuất báo cáo." },
      { status: error instanceof AppError ? error.httpStatus : 500 });
  }
}
