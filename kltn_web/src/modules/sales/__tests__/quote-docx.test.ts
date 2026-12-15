import { readFileSync } from "node:fs";
import Docxtemplater from "docxtemplater";
import PizZip from "pizzip";
import QRCode from "qrcode";
import { describe, expect, it } from "vitest";
import { defaultTransferContent, generateVietQrEmvPayload } from "@/lib/finance/vietqr";
import { setQuoteQrImage } from "@/lib/sales/quote-docx";

const bank = { bankBin: "970436", accountNumber: "1234567890", content: defaultTransferContent };

function renderQuote(count: number) {
  const zip = new PizZip(readFileSync("public/templates/quote_template.docx"));
  return new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    delimiters: { start: "{{", end: "}}" },
    nullGetter: () => "",
  }).render({
    quote_title: "Báo giá thử nghiệm",
    items: Array.from({ length: count }, (_, index) => ({
      stt: index + 1, name: `Hạng mục mẫu ${index + 1}`, unit: "Quý", quantity: 1, price: "100.000", amount: "100.000",
    })),
    payment_terms_desc: "Điều khoản mẫu\nĐợt thanh toán tiếp theo",
    bank_account_number: bank.accountNumber,
    transfer_content: bank.content,
  });
}

describe("VietQR báo giá", () => {
  it("mặc định để người nhận tự nhập số tiền, hỗ trợ gắn số tiền tùy chọn", () => {
    const staticPayload = generateVietQrEmvPayload(bank);
    expect(staticPayload).toBe("00020101021138540010A00000072701240006970436011012345678900208QRIBFTTA53037045802VN62200816PHI DICH VU KLTN6304E3AC");
    const dynamicPayload = generateVietQrEmvPayload({ ...bank, amount: 250_000 });
    expect(dynamicPayload).toContain("010212");
    expect(dynamicPayload).toContain("530370454062500005802VN");
    expect(dynamicPayload).toMatch(/6304493C$/);
  });

  it.each([1, 3, 5])("lặp đúng %i dòng dịch vụ và nhúng ảnh PNG có quan hệ trong DOCX", async (count) => {
    const doc = renderQuote(count);
    expect(doc.getFullText().match(/Hạng mục mẫu \d/g)).toHaveLength(count);
    expect(doc.getFullText()).toContain(bank.accountNumber);
    expect(doc.getFullText()).not.toMatch(/#VALUE!|##Detail_|\{\{/);
    const zip = doc.getZip();
    const png = await QRCode.toBuffer(generateVietQrEmvPayload(bank));
    setQuoteQrImage(zip, png);
    const xml = zip.file("word/document.xml")!.asText();
    const rels = zip.file("word/_rels/document.xml.rels")!.asText();
    const relationship = rels.match(/Id="([^"]+)"[^>]+Target="media\/quote-qr.png"/);
    expect(relationship).not.toBeNull();
    expect(xml).toContain(`r:embed="${relationship?.[1]}"`);
    expect(xml).toContain('cx="1440000" cy="1440000"');
    expect(xml).not.toContain("@@DHP_QR_IMAGE@@");
    expect(zip.file("word/media/quote-qr.png")!.asNodeBuffer()).toEqual(png);
  });

  it("dọn marker nếu không có ảnh", () => {
    const zip = renderQuote(1).getZip();
    setQuoteQrImage(zip);
    expect(zip.file("word/document.xml")!.asText()).not.toContain("@@DHP_QR_IMAGE@@");
    expect(zip.file("word/media/quote-qr.png")).toBeNull();
  });
});
