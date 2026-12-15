import { describe, expect, it, vi } from "vitest";
import PizZip from "pizzip";
import * as XLSX from "xlsx";
vi.mock("server-only", () => ({}));
import { extractAiDocument } from "../document-extraction";
import { AI_DOCUMENT_MAX_BYTES, publicDocumentMetadata } from "../document-schema";

function docx(xml: string) {
  return new PizZip().file("word/document.xml", xml).generate({ type: "nodebuffer", compression: "DEFLATE" });
}

/** Tiny synthetic PDF generated in memory; no customer data/files or DB. */
function pdf(pages: Array<string | null>) {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  const pageIds: number[] = [];
  for (const text of pages) {
    const stream = text === null ? "" : `BT /F1 12 Tf 50 750 Td (${text}) Tj ET`;
    const pageId = objects.length + 1;
    pageIds.push(pageId);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageId + 1} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  }
  objects[1] = `<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`;
  let data = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(data)); data += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(data);
  data += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(data);
}

describe("bounded document extraction", () => {
  it("reads UTF-8 text and exposes metadata without raw document content", async () => {
    const result = await extractAiDocument(Buffer.from("Hợp đồng dịch vụ kế toán: phí 1.000.000 đồng."), "hop-dong.txt");
    expect(result.text).toContain("1.000.000");
    expect(publicDocumentMetadata(result)).not.toHaveProperty("text");
  });
  it("reads short valid text, rather than imposing a PDF signature size on all formats", async () => {
    expect((await extractAiDocument(Buffer.from("A"), "a.txt")).text).toBe("A");
  });
  it.each(["image.png", "old.doc", "script.js", "../secret.txt", "wrong.pdf"])("rejects unsupported/unsafe/mislabeled file %s", async (name) => {
    await expect(extractAiDocument(Buffer.from("not a pdf"), name)).rejects.toMatchObject({ httpStatus: 422 });
  });
  it("rejects empty, oversized, binary or non-UTF8 text", async () => {
    for (const buffer of [Buffer.alloc(0), Buffer.alloc(AI_DOCUMENT_MAX_BYTES + 1), Buffer.from([0xff, 0xfe]), Buffer.from("abc\0def")]) {
      await expect(extractAiDocument(buffer, "a.txt")).rejects.toMatchObject({ httpStatus: 422 });
    }
  });
  it("does not silently cut long content", async () => {
    await expect(extractAiDocument(Buffer.from("A".repeat(60_001)), "a.txt")).rejects.toThrow("không tự cắt bỏ");
  });
  it("extracts DOCX paragraphs, tables and XML entities", async () => {
    const xml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Hợp đồng A &amp; B</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>1000000</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
    const result = await extractAiDocument(docx(xml), "contract.docx");
    expect(result.text).toContain("Hợp đồng A & B"); expect(result.text).toContain("1000000");
  });
  it("rejects XML DTD and expanded Office archives", async () => {
    await expect(extractAiDocument(docx('<!DOCTYPE a [<!ENTITY e "abc">]><a/>'), "x.docx")).rejects.toThrow("thực thể");
    const zip = new PizZip().file("word/document.xml", "A".repeat(21 * 1024 * 1024)).generate({ type: "nodebuffer", compression: "DEFLATE" });
    await expect(extractAiDocument(zip, "x.docx")).rejects.toThrow("giải nén");
  });
  it("reads Excel worksheet names and saved values", async () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Khách hàng", "Công nợ"], ["Demo", 500000]]), "CongNo");
    const result = await extractAiDocument(XLSX.write(book, { type: "buffer", bookType: "xlsx" }), "debt.xlsx");
    expect(result.text).toContain("Trang tính: CongNo"); expect(result.text).toContain("500000");
  });
  it("preserves Vietnamese and tax identifiers with leading zeros in CSV", async () => {
    const result = await extractAiDocument(Buffer.from("Khách hàng,MST\nDemo,0012345678"), "crm.csv");
    expect(result.text).toContain("Khách hàng"); expect(result.text).toContain("0012345678");
  });
  it("bounds sheet ranges before converting to text", async () => {
    const book = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([["Demo"]]); sheet["!ref"] = "A1:D3000";
    XLSX.utils.book_append_sheet(book, sheet, "Data");
    await expect(extractAiDocument(XLSX.write(book, { type: "buffer", bookType: "xlsx" }), "large.xlsx")).rejects.toThrow("Bảng tính quá lớn");
  });
  it("extracts a real PDF and retains page references", async () => {
    const result = await extractAiDocument(pdf(["Invoice total 1000 VND", "Due date 13/10/2026"]), "invoice.pdf");
    expect(result.pages).toBe(2); expect(result.text).toContain("[Trang 1]"); expect(result.text).toContain("1000 VND");
    expect(result.text).toContain("[Trang 2]");
  }, 20_000);
  it("OCRs missing-text pages, reports blank pages, and bounds page count", async () => {
    await expect(extractAiDocument(pdf([null]), "scan.pdf")).rejects.toThrow("OCR");
    const mixed = await extractAiDocument(pdf(["Invoice", null]), "mixed.pdf");
    expect(mixed.warnings.join(" ")).toContain("trang 2");
    await expect(extractAiDocument(pdf(Array(101).fill("Invoice")), "large.pdf")).rejects.toThrow("100 trang");
    await expect(extractAiDocument(pdf(Array(9).fill(null)), "many-scans.pdf")).rejects.toThrow("8 trang cần OCR");
  }, 45_000);
  it("terminates the real child when canceled and accepts a subsequent job", async () => {
    const controller = new AbortController();
    await expect(extractAiDocument(pdf([null]), "cancel.pdf", {
      signal: controller.signal, onStatus: () => controller.abort(),
    })).rejects.toMatchObject({ name: "AbortError" });
    expect((await extractAiDocument(Buffer.from("After cancel"), "after.txt")).text).toBe("After cancel");
  }, 20_000);
});
