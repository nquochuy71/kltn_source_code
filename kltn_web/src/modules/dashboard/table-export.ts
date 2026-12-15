import * as XLSX from "xlsx";
import { ValidationError } from "@/lib/errors";
import type { TableWidgetConfig } from "./types";

/** Export only configured columns. Values stay typed Excel cells, never executable formulas. */
export function renderDashboardTableExcel(widget: TableWidgetConfig, data: unknown): Buffer {
  if (!Array.isArray(data)) throw new ValidationError("Dữ liệu bảng không hợp lệ.");
  const columns = widget.displayConfig.columns;
  const rows = data.map((row: Record<string, unknown>) => columns.map((column) => {
    const value = row[column.key];
    if (value === null || value === undefined) return "";
    if (typeof value === "number" || typeof value === "boolean") return value;
    if (column.format === "date" && !Number.isNaN(Date.parse(String(value)))) {
      return new Date(String(value)).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    }
    const text = typeof value === "object" ? JSON.stringify(value) : String(value);
    if (text.length > 32_767) throw new ValidationError(`Nội dung cột ${column.header} vượt giới hạn của Excel.`);
    return text;
  }));
  const sheet = XLSX.utils.aoa_to_sheet([columns.map((column) => column.header), ...rows]);
  sheet["!cols"] = columns.map((column) => ({ wch: Math.min(45, Math.max(16, column.header.length + 3)) }));
  sheet["!autofilter"] = { ref: XLSX.utils.encode_range({ r: 0, c: 0 }, { r: rows.length, c: columns.length - 1 }) };
  const workbook = XLSX.utils.book_new();
  const sheetName = widget.title.replace(/[\\/?*:[\]\x00-\x1f]/g, " ").trim().slice(0, 31).replace(/^'+|'+$/g, "") || "Dữ liệu";
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
  return Buffer.from(XLSX.write(workbook, { type: "buffer", bookType: "xlsx", compression: true }));
}

export async function renderDashboardTablePdf(widget: TableWidgetConfig, data: unknown): Promise<Buffer> {
  if (!Array.isArray(data)) throw new ValidationError("Dữ liệu bảng không hợp lệ.");
  const { renderExportPdf } = await import("@/modules/ai/export-pdf");
  const columns = widget.displayConfig.columns;
  return renderExportPdf({ title: widget.title, blocks: [{ kind: "table", headers: columns.map((column) => column.header), rows: data.map((row: Record<string, unknown>) => columns.map((column) => {
    const value = row[column.key];
    if (value === null || value === undefined) return "";
    if (column.format === "date" && !Number.isNaN(Date.parse(String(value)))) return new Date(String(value)).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    if (column.format === "currency" && Number.isFinite(Number(value))) return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(Number(value));
    return typeof value === "number" ? value : typeof value === "object" ? JSON.stringify(value) : String(value);
  })) }] });
}
