import { describe, expect, it, vi } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
vi.mock("server-only", () => ({}));
import { extractAiDocument } from "../document-extraction";

function invoiceImage(format: "png" | "jpeg") {
  const canvas = createCanvas(1200, 450);
  const context = canvas.getContext("2d");
  context.fillStyle = "white"; context.fillRect(0, 0, 1200, 450);
  context.fillStyle = "black"; context.font = "bold 52px Arial";
  context.fillText("HÓA ĐƠN DỊCH VỤ 2026", 65, 90);
  context.font = "42px Arial";
  context.fillText("Phí dịch vụ kế toán: 1000000 VND", 65, 185);
  context.fillText("Ngày đến hạn: 13/10/2026", 65, 275);
  context.fillText("Khách hàng: Công ty Ví dụ", 65, 365);
  return format === "png" ? canvas.toBuffer("image/png") : canvas.toBuffer("image/jpeg");
}

/** Image-only PDF: no hidden text layer. Native OCR/render exercised in disposable child. */
function scanPdf(jpeg: Buffer) {
  const stream = "q 600 0 0 225 0 0 cm /Image1 Do Q";
  const objects = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.from("<< /Type /Pages /Count 1 /Kids [3 0 R] >>"),
    Buffer.from("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 225] /Resources << /XObject << /Image1 5 0 R >> >> /Contents 4 0 R >>"),
    Buffer.from(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`),
    Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width 1200 /Height 450 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`), jpeg, Buffer.from("\nendstream")]),
  ];
  const parts = [Buffer.from("%PDF-1.4\n")];
  const offsets = [0];
  let size = parts[0].length;
  objects.forEach((object, index) => {
    offsets.push(size);
    const part = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), object, Buffer.from("\nendobj\n")]);
    size += part.length; parts.push(part);
  });
  parts.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF`));
  return Buffer.concat(parts);
}

describe("real local OCR with bundled languages", () => {
  it.each(["png", "jpeg"] as const)("recognizes a synthetic %s image without a cloud/API provider", async (format) => {
    const statuses: string[] = [];
    const result = await extractAiDocument(invoiceImage(format), `invoice.${format}`, { onStatus: (message) => statuses.push(message) });
    expect(result.text).toContain("1000000");
    expect(result.text).toContain("13/10/2026");
    expect(result.text).toContain("dịch vụ kế toán");
    expect(result.warnings.join(" ")).toContain("OCR tiếng Việt/Anh");
    expect(statuses.join(" ")).toContain("nhận dạng chữ");
  }, 45_000);
  it("recognizes an image-only PDF and retains page markers", async () => {
    const result = await extractAiDocument(scanPdf(invoiceImage("jpeg")), "scan.pdf");
    expect(result.text).toContain("[Trang 1]");
    expect(result.text).toContain("1000000");
    expect(result.pages).toBe(1);
    expect(result.warnings.join(" ")).toContain("OCR");
  }, 45_000);
  it("rejects image dimension bombs before native decoding", async () => {
    const png = invoiceImage("png");
    png.writeUInt32BE(65_000, 16);
    await expect(extractAiDocument(png, "bomb.png")).rejects.toThrow("Ảnh quá lớn");
  });
  it.each(["png", "jpg", "jpeg"])("rejects text renamed as %s", async (format) => {
    await expect(extractAiDocument(Buffer.from("not an image"), `x.${format}`)).rejects.toMatchObject({ httpStatus: 422 });
  });
});
