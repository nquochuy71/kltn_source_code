import "server-only";
import * as XLSX from "xlsx";
import type { AiExportFormat } from "./export-format";

export type ExportBlock = { kind: "heading" | "paragraph"; text: string } | { kind: "table"; headers: string[]; rows: (string | number)[][] };
export type ExportDocument = { title: string; blocks: ExportBlock[] };

export function reportTextBlocks(content: string): ExportBlock[] {
  const lines = content.replace(/\r\n/g, "\n").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "").split("\n");
  const blocks: ExportBlock[] = [];
  const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(cell => cell.trim());
  const plain = (text: string) => text.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || /^```/.test(line)) continue;
    if (line.includes("|") && i + 1 < lines.length && /^\|?\s*:?-{3,}/.test(lines[i + 1].trim())) {
      const headers = cells(line).map(plain);
      const rows: string[][] = [];
      i++;
      while (i + 1 < lines.length && lines[i + 1].includes("|")) {
        i++;
        const row = cells(lines[i]).map(plain);
        rows.push(headers.map((_, index) => row[index] ?? ""));
      }
      blocks.push({ kind: "table", headers, rows });
    } else blocks.push({ kind: /^#{1,6}\s/.test(line) ? "heading" : "paragraph", text: plain(line.replace(/^#{1,6}\s+/, "")) });
  }
  return blocks;
}

export async function renderAiExport(format: AiExportFormat, document: ExportDocument): Promise<Buffer> {
  if (format === "pdf") {
    const { renderExportPdf } = await import("./export-pdf");
    return renderExportPdf(document);
  }
  if (format === "docx") {
    const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, HeadingLevel } = await import("docx");
    const children = [new Paragraph({ text: document.title, heading: HeadingLevel.TITLE }),
      ...document.blocks.map(block => block.kind === "table"
        ? new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [
          new TableRow({ tableHeader: true, children: block.headers.map(text => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text, bold: true })] })] })) }),
          ...block.rows.map(row => new TableRow({ children: row.map(value => new TableCell({ children: [new Paragraph(String(value))] })) })),
        ] })
        : new Paragraph({ text: block.text, ...(block.kind === "heading" ? { heading: HeadingLevel.HEADING_2 } : {}), spacing: { after: 120 } })),
    ];
    return Packer.toBuffer(new Document({ creator: "KLTN ERP", title: document.title,
      styles: { default: { document: { run: { font: "Arial", size: 22 } } } },
      sections: [{ children }],
    }));
  }
  const workbook = XLSX.utils.book_new();
  let tableIndex = 0;
  const textRows: string[][] = [];
  for (const block of document.blocks) {
    if (block.kind !== "table") { textRows.push([block.text]); continue; }
    const worksheet = XLSX.utils.aoa_to_sheet([block.headers, ...block.rows]);
    worksheet["!cols"] = block.headers.map((header, index) => ({ wch: Math.min(50, block.rows.reduce((width, row) => Math.max(width, String(row[index] ?? "").length + 2), Math.max(12, header.length + 2))) }));
    worksheet["!autofilter"] = { ref: XLSX.utils.encode_range({ r: 0, c: 0 }, { r: block.rows.length, c: block.headers.length - 1 }) };
    const name = document.title.replace(/[\\/?*:[\]]/g, " ").trim().slice(0, 27) || "Dữ liệu";
    XLSX.utils.book_append_sheet(workbook, worksheet, `${name}${tableIndex++ ? ` ${tableIndex}` : ""}`.slice(0, 31));
  }
  if (textRows.length) {
    const worksheet = XLSX.utils.aoa_to_sheet([[document.title], ...textRows]);
    worksheet["!cols"] = [{ wch: 100 }];
    const noteName = tableIndex ? "Ghi chú" : "Nội dung";
    XLSX.utils.book_append_sheet(workbook, worksheet, workbook.SheetNames.includes(noteName) ? `${noteName} bổ sung` : noteName);
  }
  return Buffer.from(XLSX.write(workbook, { type: "buffer", bookType: "xlsx", compression: true }));
}
