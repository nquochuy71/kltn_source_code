import { requireRole } from "@/lib/session";
import { prisma } from "@/lib/db";
import Link from "next/link";
import { ChevronLeft, Upload, FileSpreadsheet, CheckCircle2, AlertTriangle } from "lucide-react";
import { importCustomersExcel } from "@/modules/crm/import-action";
import { formatDate } from "@/lib/format";
import type { Role } from "@prisma/client";

type SP = { batchId?: string };

export default async function CustomerImportPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const sp = await searchParams;
  await requireRole(["CEO", "MANAGER", "SALES"] as Role[]);
  
  const batches = await prisma.importBatch.findMany({
    orderBy: { createdAt: "desc" },
    take: 10,
  });

  const selectedBatchId = sp.batchId;
  const selectedBatch = selectedBatchId
    ? await prisma.importBatch.findUnique({
        where: { id: selectedBatchId },
        include: {
          rows: {
            orderBy: { rowNumber: "asc" },
          },
        },
      })
    : null;

  async function uploadAction(fd: FormData) {
    "use server";
    const res = await importCustomersExcel(fd);
    if (res.ok) {
      const next = `/customers/import?batchId=${res.batchId}`;
      const { redirect } = await import("next/navigation");
      redirect(next);
    }
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex items-center gap-3">
        <Link href="/customers" className="rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900 p-2 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 transition-all">
          <ChevronLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 md:text-2xl font-display">
            Import khách hàng từ Excel
          </h1>
          <p className="text-xs text-zinc-500">
            Tải lên danh sách khách hàng hàng loạt từ tệp bảng tính (.xlsx).
          </p>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        {/* Upload Column */}
        <div className="space-y-6 md:col-span-2">
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 ">
            <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-500 mb-4">Tải tệp Excel lên</h2>
            
            <form action={uploadAction} className="space-y-4">
              <div className="flex flex-col items-center justify-center border-2 border-dashed border-zinc-200 dark:border-zinc-800 rounded-lg p-8 bg-zinc-50/50 dark:bg-zinc-900/10 text-center hover:bg-zinc-100/50 dark:hover:bg-zinc-900/20 transition-all group">
                <Upload className="h-8 w-8 text-zinc-400 group-hover:text-brand-500 transition-colors mb-3" />
                <span className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">Chọn file Excel</span>
                <span className="text-xs text-zinc-400 mt-1">Định dạng hỗ trợ: .xlsx, tối đa 10MB</span>
                <input
                  type="file"
                  name="file"
                  accept=".xlsx"
                  required
                  className="mt-4 text-xs file:mr-2 file:rounded-lg file:border-0 file:bg-zinc-100 dark:file:bg-zinc-800 file:px-3 file:py-1.5 file:text-zinc-600 dark:file:text-zinc-300 file:font-semibold cursor-pointer"
                />
              </div>

              <div className="rounded-lg bg-zinc-50 dark:bg-zinc-900/30 p-4 border border-zinc-200/50 dark:border-zinc-800/50">
                <h3 className="text-xs font-bold text-zinc-700 dark:text-zinc-300 uppercase tracking-wider mb-2">Định dạng file mẫu yêu cầu</h3>
                <ul className="text-xs text-zinc-500 space-y-1.5 list-disc pl-4">
                  <li>Cột <b className="text-zinc-700 dark:text-zinc-300">Tên doanh nghiệp</b>: Tên công ty hoặc khách hàng.</li>
                  <li>Cột <b className="text-zinc-700 dark:text-zinc-300">Mã số thuế</b>: Mã số thuế hoặc mã định danh doanh nghiệp (không trùng lặp).</li>
                  <li>Các cột tùy chọn: <i>Mã hồ sơ, Địa chỉ, Lĩnh vực kinh doanh, Vốn điều lệ, Ngày thành lập, Người đại diện pháp luật, Trạng thái dịch vụ (ACTIVE, LEAD, PAUSED...).</i></li>
                  <li>Cột liên hệ tùy chọn: <i>Tên người liên hệ, SĐT liên hệ, Email liên hệ.</i></li>
                </ul>
              </div>

              <button
                type="submit"
                className="w-full rounded-lg bg-brand-500 hover:bg-brand-600 px-4 py-3 text-sm font-semibold text-white  transition-all flex items-center justify-center gap-2"
              >
                <FileSpreadsheet className="h-4 w-4" />
                Bắt đầu xử lý nhập dữ liệu
              </button>
            </form>
          </div>

          {/* Import Results Detail */}
          {selectedBatch && (
            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6  space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-4">
                <div>
                  <h3 className="font-bold text-zinc-900 dark:text-zinc-50 text-base">Kết quả của lô: {selectedBatch.source}</h3>
                  <p className="text-xs text-zinc-400">Tạo lúc {formatDate(selectedBatch.createdAt)}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="flex items-center gap-1 text-xs font-semibold text-green-600 dark:text-green-400">
                    <CheckCircle2 className="h-4 w-4" /> Thành công: {selectedBatch.okCount}
                  </span>
                  <span className="flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400">
                    <AlertTriangle className="h-4 w-4" /> Lỗi: {selectedBatch.errorCount}
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead>
                    <tr className="bg-zinc-50 dark:bg-zinc-900/50 text-[10px] uppercase font-bold text-zinc-500 tracking-wider border-b border-zinc-100 dark:border-zinc-800">
                      <th className="px-4 py-2">Dòng</th>
                      <th className="px-4 py-2">Mã số thuế</th>
                      <th className="px-4 py-2">Tên công ty</th>
                      <th className="px-4 py-2">Trạng thái</th>
                      <th className="px-4 py-2">Chi tiết thông báo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
                    {selectedBatch.rows.map((row) => {
                      let data: Record<string, string | null> = {};
                      try {
                        data = JSON.parse(row.rawData ?? "{}");
                      } catch {}
                      const name = data["Tên doanh nghiệp"] || data["Tên Khách Hàng"] || data["Tên"] || "N/A";
                      const taxCode = data["Mã số thuế"] || data["MST"] || "N/A";
                      return (
                        <tr key={row.id} className="hover:bg-zinc-50/50 dark:hover:bg-zinc-900/20">
                          <td className="px-4 py-2 font-mono text-zinc-400">{row.rowNumber}</td>
                          <td className="px-4 py-2 font-mono">{taxCode}</td>
                          <td className="px-4 py-2 font-semibold text-zinc-700 dark:text-zinc-300">{name}</td>
                          <td className="px-4 py-2">
                            <span className={`inline-flex rounded-md px-2 py-0.5 text-[10px] font-bold ${
                              row.status === "OK" ? "bg-green-100 text-green-700 dark:bg-green-950/20 dark:text-green-400" : "bg-red-100 text-red-700 dark:bg-red-950/20 dark:text-red-400"
                            }`}>
                              {row.status}
                            </span>
                          </td>
                          <td className="px-4 py-2 text-zinc-500 italic max-w-xs truncate" title={row.message ?? ""}>
                            {row.message}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Import History Column */}
        <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6  h-fit">
          <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-500 mb-4">Lịch sử import</h2>
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {batches.map((b) => (
              <Link
                key={b.id}
                href={`/customers/import?batchId=${b.id}`}
                className={`block py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900/20 px-2 rounded-lg transition-all ${
                  selectedBatchId === b.id ? "bg-zinc-50 dark:bg-zinc-900/40 border border-zinc-200 dark:border-zinc-800" : ""
                }`}
              >
                <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 truncate" title={b.source}>
                  {b.source}
                </div>
                <div className="flex items-center justify-between text-[10px] text-zinc-400 mt-1">
                  <span>{formatDate(b.createdAt)}</span>
                  <span>
                    OK: {b.okCount} / Lỗi: {b.errorCount}
                  </span>
                </div>
              </Link>
            ))}
            {batches.length === 0 && (
              <div className="py-8 text-center text-xs text-zinc-400">
                Chưa có lô import nào.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
