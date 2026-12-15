// This module is only loaded in disposable child processes, never the web process.
import PizZip from "pizzip";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import * as XLSX from "xlsx";
import { createRequire } from "node:module";
import { copyFile, access } from "node:fs/promises";
import path from "node:path";

const require = createRequire(import.meta.url);
export const DOCUMENT_PARSER_LIMITS = Object.freeze({
  maxBytes: 10 * 1024 * 1024, maxCharacters: 60_000, maxPages: 100,
  maxOcrPages: 8, maxOcrPixels: 4_000_000, maxOcrDimension: 2_500,
  maxInputImagePixels: 12_000_000, maxInputImageDimension: 6_000,
  maxOfficeExpandedBytes: 20 * 1024 * 1024, maxSpreadsheetCells: 10_000,
});

export class DocumentParserError extends Error {
  constructor(message, code = "VALIDATION") { super(message); this.code = code; }
}

function assertOfficeArchive(buffer) {
  if (buffer.length < 4 || buffer.readUInt16LE(0) !== 0x4b50) throw new DocumentParserError("Tệp Office không đúng định dạng hoặc đã bị hỏng.");
  const zip = new PizZip(buffer);
  const entries = Object.values(zip.files);
  if (entries.length > 2_000) throw new DocumentParserError("Tệp Office có quá nhiều thành phần. Vui lòng chia nhỏ tệp.");
  let expanded = 0;
  for (const entry of entries) {
    if (entry.dir) continue;
    const size = entry._data?.uncompressedSize;
    if (!Number.isSafeInteger(size) || size < 0) throw new DocumentParserError("Không xác minh được dung lượng giải nén của tệp Office.");
    expanded += size;
    if (expanded > DOCUMENT_PARSER_LIMITS.maxOfficeExpandedBytes) throw new DocumentParserError("Nội dung giải nén của tệp Office quá lớn. Vui lòng chia nhỏ tệp.");
  }
  return zip;
}

function docxText(buffer) {
  const zip = assertOfficeArchive(buffer);
  if (!zip.file("word/document.xml")) throw new DocumentParserError("Tệp không phải tài liệu DOCX hợp lệ.");
  const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: true, trimValues: false, parseTagValue: false });
  const text = [];
  const walk = (nodes, depth = 0) => {
    if (depth > 128) throw new DocumentParserError("Cấu trúc DOCX quá phức tạp. Vui lòng xuất lại thành PDF có chữ.");
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
      for (const [tag, children] of Object.entries(node)) {
        if (tag === "w:t") {
          for (const child of children) if (typeof child["#text"] === "string") text.push(child["#text"]);
        } else if (tag === "w:tab") text.push("\t");
        else if (tag === "w:br") text.push("\n");
        else {
          walk(children, depth + 1);
          if (["w:p", "w:tr"].includes(tag)) text.push("\n");
          if (tag === "w:tc") text.push("\t");
        }
      }
    }
  };
  for (const name of Object.keys(zip.files).filter((key) => /^word\/(document|header\d+|footer\d+|footnotes|endnotes)\.xml$/.test(key))) {
    const xml = zip.file(name).asText();
    if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) throw new DocumentParserError("Tệp DOCX chứa XML không hợp lệ hoặc khai báo thực thể không được hỗ trợ.");
    walk(parser.parse(xml)); text.push("\n");
  }
  return text.join("");
}

function decodeText(buffer) {
  let value;
  try { value = new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
  catch { throw new DocumentParserError("Tệp văn bản phải dùng mã hóa UTF-8. Vui lòng lưu lại tệp với mã hóa UTF-8."); }
  if (value.includes("\0")) throw new DocumentParserError("Tệp chứa dữ liệu nhị phân, không phải văn bản UTF-8.");
  return value;
}

function spreadsheetText(buffer, format) {
  if (format === "xlsx") assertOfficeArchive(buffer);
  if (format === "xls" && buffer.subarray(0, 8).toString("hex") !== "d0cf11e0a1b11ae1") throw new DocumentParserError("Tệp XLS không đúng định dạng. Vui lòng xuất lại thành XLSX hoặc CSV.");
  const workbook = XLSX.read(format === "csv" ? decodeText(buffer) : buffer, {
    type: format === "csv" ? "string" : "buffer", raw: format === "csv",
    cellFormula: false, cellHTML: false, cellNF: false, bookVBA: false,
  });
  if (workbook.SheetNames.length > 20) throw new DocumentParserError("Tệp có hơn 20 trang tính. Vui lòng chia nhỏ tệp.");
  let cells = 0;
  return workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    if (!sheet["!ref"]) return `Trang tính: ${name} (trống)`;
    const range = XLSX.utils.decode_range(sheet["!ref"]);
    cells += (range.e.r - range.s.r + 1) * (range.e.c - range.s.c + 1);
    if (range.e.r >= 2_000 || range.e.c >= 100 || cells > DOCUMENT_PARSER_LIMITS.maxSpreadsheetCells) throw new DocumentParserError("Bảng tính quá lớn (tối đa 2.000 dòng, 100 cột và 10.000 ô). Vui lòng chọn vùng dữ liệu nhỏ hơn.");
    return `Trang tính: ${name}\n${XLSX.utils.sheet_to_csv(sheet, { FS: "\t", blankrows: false })}`;
  }).join("\n\n");
}

/** Read dimensions BEFORE handing compressed images to native decoders. No image URLs allowed. */
export function imageDimensions(buffer, format) {
  let dimensions;
  if (format === "png") {
    if (buffer.length < 33 || buffer.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a"
      || buffer.toString("ascii", 12, 16) !== "IHDR" || buffer.readUInt32BE(8) !== 13) throw new DocumentParserError("Tệp không phải ảnh PNG hợp lệ.");
    dimensions = { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
    // Animation can contain extra frame allocations; this feature only handles static images.
    let offset = 8;
    while (offset + 12 <= buffer.length) {
      const length = buffer.readUInt32BE(offset);
      const tag = buffer.toString("ascii", offset + 4, offset + 8);
      if (tag === "acTL") throw new DocumentParserError("Ảnh PNG động không được hỗ trợ. Vui lòng gửi ảnh tĩnh.");
      if (offset + length + 12 > buffer.length) throw new DocumentParserError("Tệp PNG bị hỏng.");
      offset += length + 12;
      if (tag === "IEND") break;
    }
  } else {
    if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) throw new DocumentParserError("Tệp không phải ảnh JPEG hợp lệ.");
    let offset = 2;
    while (offset + 4 <= buffer.length) {
      if (buffer[offset++] !== 0xff) throw new DocumentParserError("Tệp JPEG bị hỏng.");
      while (buffer[offset] === 0xff) offset++;
      const marker = buffer[offset++];
      if (marker === 0xda || marker === 0xd9) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > buffer.length) break;
      const length = buffer.readUInt16BE(offset);
      if (length < 2 || offset + length > buffer.length) throw new DocumentParserError("Tệp JPEG bị hỏng.");
      if ([0xc0, 0xc1, 0xc2].includes(marker)) {
        if (length < 8 || dimensions) throw new DocumentParserError("Cấu trúc JPEG không được hỗ trợ.");
        dimensions = { height: buffer.readUInt16BE(offset + 3), width: buffer.readUInt16BE(offset + 5) };
      }
      offset += length;
    }
    if (!dimensions) throw new DocumentParserError("Không đọc được kích thước JPEG. Vui lòng xuất lại ảnh.");
  }
  if (!dimensions.width || !dimensions.height || dimensions.width > DOCUMENT_PARSER_LIMITS.maxInputImageDimension
    || dimensions.height > DOCUMENT_PARSER_LIMITS.maxInputImageDimension
    || dimensions.width * dimensions.height > DOCUMENT_PARSER_LIMITS.maxInputImagePixels) {
    throw new DocumentParserError("Ảnh quá lớn: tối đa 12 triệu điểm ảnh và 6.000 px mỗi chiều. Vui lòng thu nhỏ ảnh.");
  }
  return dimensions;
}

function renderSize(width, height, maxDimension = DOCUMENT_PARSER_LIMITS.maxOcrDimension, maxPixels = DOCUMENT_PARSER_LIMITS.maxOcrPixels) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || width / height > 30 || height / width > 30) throw new DocumentParserError("Tỷ lệ/kích thước trang không phù hợp để OCR.");
  const scale = Math.min(maxDimension / Math.max(width, height), Math.sqrt(maxPixels / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

async function createLocalOcr() {
  try {
    // Parent owns this exact disposable directory and removes it after exit/cancellation.
    const langPath = process.env.AI_DOCUMENT_TEMP_DIR;
    if (!langPath || !path.isAbsolute(langPath) || !path.basename(langPath).startsWith("ai-document-")) throw new Error("Missing local OCR directory");
    await Promise.all(["eng", "vie"].map(async (code) => {
      const source = require.resolve(`@tesseract.js-data/${code}/4.0.0_best_int/${code}.traineddata.gz`);
      await access(source); // Fail before worker creation, never fall back to CDN.
      await copyFile(source, path.join(langPath, `${code}.traineddata.gz`));
    }));
    const { createWorker } = await import("tesseract.js");
    const workerPath = require.resolve("tesseract.js/src/worker-script/node/index.js");
    const worker = await createWorker(["vie", "eng"], 1, {
      workerPath, cacheMethod: "none", gzip: true, legacyCore: false, legacyLang: false,
      // Explicit local path, no CDN fallback. cacheMethod:none avoids extracted cache files.
      langPath,
      corePath: path.dirname(require.resolve("tesseract.js-core/package.json")),
      errorHandler: () => {},
    });
    await worker.setParameters({ preserve_interword_spaces: "1", user_defined_dpi: "150" });
    return worker;
  } catch {
    throw new DocumentParserError("OCR chưa sẵn sàng. Hãy kiểm tra cài đặt Tesseract và gói ngôn ngữ tiếng Việt/Anh tại máy chủ.", "OCR_UNAVAILABLE");
  }
}

const OCR_WARNING = "Nội dung được nhận dạng OCR tiếng Việt/Anh; có thể sai số tiền, ngày tháng và mã số. Hãy đối chiếu bản gốc trước khi sử dụng.";

async function imageText(buffer, format, status, warnings) {
  const dims = imageDimensions(buffer, format);
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const image = await loadImage(buffer);
  if (image.width !== dims.width || image.height !== dims.height) throw new DocumentParserError("Kích thước ảnh không khớp dữ liệu đầu tệp.");
  const size = renderSize(dims.width, dims.height);
  const canvas = createCanvas(size.width, size.height);
  const context = canvas.getContext("2d");
  context.fillStyle = "white"; context.fillRect(0, 0, size.width, size.height);
  context.drawImage(image, 0, 0, size.width, size.height);
  status("Đang nhận dạng chữ tiếng Việt/Anh trong ảnh…");
  const worker = await createLocalOcr();
  try {
    const { data } = await worker.recognize(canvas.toBuffer("image/png"));
    warnings.push(OCR_WARNING);
    if (data.confidence < 60) warnings.push("Độ tin cậy OCR thấp; nên gửi ảnh rõ hơn và kiểm tra kỹ nội dung.");
    return data.text;
  } finally { await worker.terminate(); }
}

async function pdfText(buffer, metadata, status) {
  if (!buffer.subarray(0, 1024).includes(Buffer.from("%PDF-"))) throw new DocumentParserError("Tệp không phải PDF hợp lệ.");
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({
    data: new Uint8Array(buffer), isEvalSupported: false, useWorkerFetch: false, enableXfa: false,
    verbosity: 0, stopAtErrors: true, maxImageSize: DOCUMENT_PARSER_LIMITS.maxInputImagePixels,
    canvasMaxAreaInBytes: DOCUMENT_PARSER_LIMITS.maxOcrPixels * 4,
  });
  let ocr;
  try {
    const info = await parser.getInfo();
    if (info.total > DOCUMENT_PARSER_LIMITS.maxPages) throw new DocumentParserError("PDF có hơn 100 trang. Vui lòng chia nhỏ tệp.");
    metadata.pages = info.total;
    const result = await parser.getText({ pageJoiner: "", parseHyperlinks: false });
    const emptyPages = result.pages.filter((page) => !page.text.trim());
    if (result.pages.some((page) => page.text.trim())) {
      metadata.warnings.push("Trang có lớp chữ được đọc trực tiếp; chữ nằm trong ảnh trên cùng trang có thể chưa được nhận dạng. Hãy đối chiếu bản gốc.");
    }
    if (emptyPages.length > DOCUMENT_PARSER_LIMITS.maxOcrPages) throw new DocumentParserError("PDF có hơn 8 trang cần OCR. Vui lòng chia nhỏ tệp; hệ thống không bỏ qua các trang vượt giới hạn.");
    if (emptyPages.length) {
      // Collect dimensions without rasterizing before applying pixel limits.
      const details = await parser.getInfo({ parsePageInfo: true, partial: emptyPages.map((page) => page.num) });
      const sizes = emptyPages.map((page) => {
        const dims = details.pages.find((item) => item.pageNumber === page.num);
        if (!dims) throw new DocumentParserError("Không đọc được kích thước trang PDF.");
        return renderSize(dims.width, dims.height);
      });
      ocr = await createLocalOcr();
      const lowConfidence = [];
      const noText = [];
      for (const [index, page] of emptyPages.entries()) {
        status(`Đang OCR trang ${page.num}/${info.total} (${index + 1}/${emptyPages.length})…`);
        const screenshot = await parser.getScreenshot({ partial: [page.num], desiredWidth: sizes[index].width, imageDataUrl: false, imageBuffer: true });
        const rendered = screenshot.pages[0];
        if (!rendered || rendered.width > DOCUMENT_PARSER_LIMITS.maxOcrDimension + 1
          || rendered.height > DOCUMENT_PARSER_LIMITS.maxOcrDimension + 1
          || rendered.width * rendered.height > DOCUMENT_PARSER_LIMITS.maxOcrPixels + 5_000) throw new DocumentParserError("Trang PDF vượt giới hạn ảnh OCR.");
        const { data } = await ocr.recognize(Buffer.from(rendered.data));
        page.text = data.text.trim();
        if (!page.text) noText.push(page.num);
        else if (data.confidence < 60) lowConfidence.push(page.num);
      }
      metadata.warnings.push(OCR_WARNING);
      if (lowConfidence.length) metadata.warnings.push(`OCR có độ tin cậy thấp ở trang ${lowConfidence.join(", ")}; hãy đối chiếu bản gốc.`);
      if (noText.length) metadata.warnings.push(`Không tìm thấy chữ sau OCR ở trang ${noText.join(", ")}; trang có thể trống hoặc ảnh không rõ.`);
    }
    if (result.pages.every((page) => !page.text.trim())) return "";
    return result.pages.map((page) => `[Trang ${page.num}]\n${page.text}`).join("\n\n");
  } finally { if (ocr) await ocr.terminate(); await parser.destroy(); }
}

export async function parseAiDocument(buffer, inputMetadata, status = () => {}) {
  const metadata = { ...inputMetadata, warnings: [] };
  if (!Buffer.isBuffer(buffer) || buffer.length < 1 || buffer.length > DOCUMENT_PARSER_LIMITS.maxBytes
    || metadata.size !== buffer.length || typeof metadata.name !== "string"
    || metadata.name.length > 255 || /[\\/\0\r\n]/.test(metadata.name)
    || !["pdf", "docx", "xlsx", "xls", "csv", "txt", "md", "png", "jpg", "jpeg"].includes(metadata.format)) throw new DocumentParserError("Dữ liệu tệp không hợp lệ.");
  status("Đang đọc tệp trong tiến trình riêng…");
  let text;
  try {
    if (metadata.format === "pdf") text = await pdfText(buffer, metadata, status);
    else if (metadata.format === "docx") text = docxText(buffer);
    else if (["xlsx", "xls", "csv"].includes(metadata.format)) {
      text = spreadsheetText(buffer, metadata.format);
      metadata.warnings.push("Chỉ đọc dữ liệu lưu trong tệp; không tính lại công thức hoặc đối soát với dữ liệu ERP.");
    } else if (["png", "jpg", "jpeg"].includes(metadata.format)) text = await imageText(buffer, metadata.format, status, metadata.warnings);
    else text = decodeText(buffer);
  } catch (error) {
    if (error instanceof DocumentParserError) throw error;
    const password = error instanceof Error && /password|encrypted/i.test(error.name + error.message);
    throw new DocumentParserError(password ? "Tệp được bảo vệ bằng mật khẩu. Vui lòng gửi bản không có mật khẩu."
      : "Không đọc được tệp. Tệp có thể bị hỏng hoặc không đúng định dạng; hãy xuất lại và gửi lại.");
  }
  text = text.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim();
  if (!text) throw new DocumentParserError("Không tìm thấy nội dung chữ trong tệp sau khi đọc/OCR. Vui lòng gửi ảnh rõ hơn hoặc PDF có chữ.");
  if (text.length > DOCUMENT_PARSER_LIMITS.maxCharacters) throw new DocumentParserError("Tệp có hơn 60.000 ký tự nội dung. Vui lòng chia nhỏ tệp; hệ thống không tự cắt bỏ nội dung để tóm tắt.");
  return { ...metadata, text };
}

/** One bounded knowledge page per child. Never changes interactive chat limits. */
export async function parseKnowledgePdf(buffer, metadata, pageNumber, status = () => {}) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > 50 * 1024 * 1024
    || metadata.size !== buffer.length || metadata.format !== "pdf"
    || typeof metadata.name !== "string" || metadata.name.length > 255 || /[\\/\0\r\n]/.test(metadata.name)
    || !buffer.subarray(0, 1024).includes(Buffer.from("%PDF-"))) throw new DocumentParserError("Tệp PDF không hợp lệ hoặc vượt 50 MB.");
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: new Uint8Array(buffer), isEvalSupported: false, useWorkerFetch: false,
    enableXfa: false, verbosity: 0, stopAtErrors: true, maxImageSize: DOCUMENT_PARSER_LIMITS.maxInputImagePixels,
    canvasMaxAreaInBytes: 9_000_000 * 4 });
  let ocr;
  try {
    const info = await parser.getInfo();
    if (!Number.isInteger(info.total) || info.total < 1 || info.total > 300) throw new DocumentParserError("Kho tri thức hỗ trợ PDF từ 1 đến 300 trang.");
    const result = { name: metadata.name, size: buffer.length, format: "pdf", totalPages: info.total,
      text: "", warnings: [], needsReview: false };
    if (pageNumber === undefined) return result;
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > info.total) throw new DocumentParserError("Số trang không hợp lệ.");
    result.pageNumber = pageNumber;
    const extracted = await parser.getText({ partial: [pageNumber], pageJoiner: "", parseHyperlinks: false });
    const page = extracted.pages.find((item) => item.num === pageNumber);
    if (!page) throw new DocumentParserError("Bộ đọc PDF không trả về trang được yêu cầu.");
    const direct = page.text.trim();
    // Inspect image operators as well: a footer/text layer alone does not prove a scan was read.
    const pdfPage = await (await parser.load()).getPage(pageNumber);
    const operators = await pdfPage.getOperatorList();
    const { OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const imageOps = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectRepeat]);
    const hasImages = operators.fnArray.some((op) => imageOps.has(op));
    if (direct && !hasImages) {
      result.text = direct; result.method = "TEXT";
    } else {
      status(`Đang OCR trang ${pageNumber}/${info.total}…`);
      const viewport = pdfPage.getViewport({ scale: 1 });
      const size = renderSize(viewport.width, viewport.height, 3508, 9_000_000);
      const screenshot = await parser.getScreenshot({ partial: [pageNumber], desiredWidth: size.width, imageDataUrl: false, imageBuffer: true });
      const rendered = screenshot.pages[0];
      if (!rendered || rendered.width > 3509 || rendered.height > 3509 || rendered.width * rendered.height > 9_005_000) throw new DocumentParserError("Trang PDF vượt giới hạn ảnh OCR.");
      ocr = await createLocalOcr();
      const { data } = await ocr.recognize(Buffer.from(rendered.data));
      result.method = direct ? "MIXED" : "OCR";
      result.confidence = Math.max(0, Math.min(100, data.confidence));
      result.text = direct ? `${direct}\n\n[Nội dung OCR toàn trang để đối chiếu]\n${data.text.trim()}` : data.text.trim();
      // Do not silently choose one of two overlapping readings of a mixed page.
      result.needsReview = Boolean(direct) || !data.text.trim() || data.confidence < 75;
      result.warnings.push(OCR_WARNING);
      if (direct) result.warnings.push("Trang có cả lớp chữ và ảnh. Kiểm tra hai phần đọc, bỏ nội dung lặp và giữ đúng thứ tự/bảng trước khi xác nhận.");
      if (!data.text.trim()) result.warnings.push("Không đọc được chữ; cần xác nhận trang trống hoặc bổ sung nội dung từ bản gốc.");
      if (data.text.trim() && data.confidence < 75) result.warnings.push("Độ tin cậy OCR thấp; cần kiểm tra trang này.");
    }
    result.text = result.text.replace(/\r\n?/g, "\n").trim();
    if (result.text.length > 60_000) throw new DocumentParserError("Nội dung trang vượt 60.000 ký tự. Không tự cắt nội dung; cần kiểm tra bản gốc.");
    return result;
  } finally { if (ocr) await ocr.terminate(); await parser.destroy(); }
}
