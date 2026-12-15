import { z } from "zod";
import { requireMisaActor } from "@/modules/finance/misa-access";
import { downloadMisaInvoice } from "@/modules/finance/misa-service";
import { MisaApiError } from "@/modules/finance/misa-client";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
  try {
    const invoiceId = z.string().trim().min(1).max(100).parse((await params).id);
    const search = new URL(request.url).searchParams;
    const format = z.enum(["Pdf", "Xml"]).parse(search.get("format"));
    const disposition = z.enum(["inline", "attachment"]).parse(search.get("disposition") ?? "attachment");
    const actor = await requireMisaActor("finance.view");
    if (!await prisma.invoice.findFirst({ where: { id: invoiceId, deletedAt: null, customer: { deletedAt: null } }, select: { id: true } })) throw new Error("Không tìm thấy hóa đơn.");
    const file = await downloadMisaInvoice(invoiceId, format);
    await prisma.auditLog.create({ data: { userId: actor.id, action: "finance.misa.download", entityType: "Invoice", entityId: invoiceId, detail: JSON.stringify({ environment: "TEST", format, disposition }) } });
    return new Response(new Uint8Array(file.content), { headers: { ...headers, "Content-Type": file.mime, "Content-Disposition": `${format === "Pdf" ? disposition : "attachment"}; filename="${file.filename}"` } });
  } catch (error) {
    return Response.json({ success: false, message: error instanceof MisaApiError ? error.message : "Không thể tải hóa đơn MISA. Kiểm tra đăng nhập, quyền xem, cấu hình và trạng thái phát hành." }, { status: 400, headers });
  }
}
