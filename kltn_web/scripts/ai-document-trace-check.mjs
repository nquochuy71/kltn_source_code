// Verify a built deployment can execute parsers/OCR using ONLY its traced runtime files.
// No database, credentials, uploaded files or real customer data are accessed.
import { readFile, mkdir, copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createCanvas } from "@napi-rs/canvas";
import PizZip from "pizzip";
import { aiDocumentRuntimeGlobs } from "./ai-document-runtime.mjs";

const project = process.cwd();
const manifests = [
  ".next/server/app/api/ai/documents/summarize/route.js.nft.json",
  ".next/server/app/api/ai/knowledge/route.js.nft.json",
  ".next/server/app/api/internal/cron/ai-knowledge-ingestion/route.js.nft.json",
  ".next/server/app/api/chat/attachments/[id]/summarize/route.js.nft.json",
];
const directories = aiDocumentRuntimeGlobs(project).slice(1).map((glob) => glob.slice(2, -5));
const isRuntime = (name) => name.startsWith("scripts/ai-document-")
  || directories.some((directory) => name.startsWith(directory));

const image = createCanvas(1100, 180);
const context = image.getContext("2d");
context.fillStyle = "white"; context.fillRect(0, 0, 1100, 180);
context.fillStyle = "black"; context.font = "48px Arial";
context.fillText("Phí dịch vụ kế toán: 1000000 VND", 40, 100);
const png = image.toBuffer("image/png");

function scanPdf(jpeg) {
  const stream = "q 550 0 0 90 0 0 cm /Image1 Do Q";
  const objects = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.from("<< /Type /Pages /Count 1 /Kids [3 0 R] >>"),
    Buffer.from("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 550 90] /Resources << /XObject << /Image1 5 0 R >> >> /Contents 4 0 R >>"),
    Buffer.from(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`),
    Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width 1100 /Height 180 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`), jpeg, Buffer.from("\nendstream")]),
  ];
  const parts = [Buffer.from("%PDF-1.4\n")];
  const offsets = [0]; let size = parts[0].length;
  objects.forEach((object, index) => {
    offsets.push(size);
    const part = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), object, Buffer.from("\nendobj\n")]);
    size += part.length; parts.push(part);
  });
  parts.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF`));
  return Buffer.concat(parts);
}

async function smoke(directory, buffer, name, format) {
  const task = await mkdtemp(path.join(directory, "ai-document-"));
  const environment = { NODE_ENV: "production", TZ: "UTC", AI_DOCUMENT_TEMP_DIR: task };
  for (const key of ["SystemRoot", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR"]) if (process.env[key]) environment[key] = process.env[key];
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--max-old-space-size=256", path.join(directory, "scripts", "ai-document-worker.mjs")], {
      cwd: directory, env: environment, windowsHide: true, serialization: "advanced", stdio: ["ignore", "ignore", "pipe", "ipc"],
    });
    let result;
    let diagnostic = "";
    child.stderr.on("data", (chunk) => { if (diagnostic.length < 2_000) diagnostic += chunk.toString().slice(0, 2_000 - diagnostic.length); });
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("Traced parser smoke timed out")); }, 30_000);
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("message", (message) => {
      if (message?.type === "error") result = new Error(`Traced parser failure: ${message.message}`);
      if (message?.type === "result") result = message.document;
    });
    child.once("exit", () => {
      clearTimeout(timer);
      if (result instanceof Error) reject(result);
      else if (result?.text) resolve(result.text);
      else reject(new Error(`Traced parser ${name} exited without a result: ${diagnostic}`));
    });
    child.send({ type: "extract", buffer, metadata: { name, format, size: buffer.length, warnings: [] } });
  });
}

for (const manifestName of manifests) {
  const manifestPath = path.resolve(project, manifestName);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const files = new Map();
  for (const entry of manifest.files) {
    const source = path.resolve(path.dirname(manifestPath), entry);
    const relative = path.relative(project, source).replaceAll("\\", "/");
    if (!relative.startsWith("../") && isRuntime(relative)) files.set(relative, source);
  }
  for (const required of ["scripts/ai-document-worker.mjs", "scripts/ai-document-parser.mjs", "node_modules/@tesseract.js-data/vie/4.0.0_best_int/vie.traineddata.gz", "node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"]) {
    if (!files.has(required)) throw new Error(`${manifestName}: missing ${required}`);
  }
  const directory = await mkdtemp(path.join(tmpdir(), "ai-document-trace-"));
  try {
    for (const [relative, source] of files) {
      const target = path.join(directory, relative);
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(source, target);
    }
    const text = await smoke(directory, Buffer.from("Synthetic accounting contract 1000000 VND"), "demo.txt", "txt");
    const csv = await smoke(directory, Buffer.from("Khách hàng,MST\nDemo,0012345678"), "demo.csv", "csv");
    const ocr = await smoke(directory, png, "demo.png", "png");
    const pdf = await smoke(directory, scanPdf(image.toBuffer("image/jpeg")), "demo.pdf", "pdf");
    const docxBuffer = new PizZip().file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Hợp đồng 1000000 VND</w:t></w:r></w:p></w:body></w:document>').generate({ type: "nodebuffer", compression: "DEFLATE" });
    const docx = await smoke(directory, docxBuffer, "demo.docx", "docx");
    if (!text.includes("1000000") || !csv.includes("0012345678") || !ocr.includes("1000000") || !pdf.includes("1000000") || !docx.includes("1000000")) throw new Error("Traced parser produced unexpected synthetic values");
    process.stdout.write(`${manifestName}: ${files.size} runtime files; TXT, CSV, DOCX, PNG OCR, scan-PDF OCR PASS\n`);
  } finally {
    if (path.dirname(path.resolve(directory)) === path.resolve(tmpdir()) && path.basename(directory).startsWith("ai-document-trace-")) {
      await rm(directory, { recursive: true, force: true });
    }
  }
}
