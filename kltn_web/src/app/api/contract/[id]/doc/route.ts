import { getActor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { loadFile } from "@/lib/storage";
import { getCustomerScopeWhere, hasPermissionAsync } from "@/lib/rbac";
import { convertDocxToPdf, isDocxToPdfAvailable } from "@/lib/docx-to-pdf";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const pdfCache = new Map<string, Buffer>();
const PDF_CACHE_MAX = 30;
const pdfInflight = new Map<string, Promise<Buffer>>();
const PDF_DISK_DIR = path.join(os.tmpdir(), "kltn-contract-pdf-cache");

// Cache đĩa sống sót qua hot-reload/restart dev server; khóa gồm att.id + updatedAt nên sửa hợp đồng sẽ tự vô hiệu.
async function readDiskPdf(attId: string, stamp: number): Promise<Buffer | null> {
  try {
    const b = await readFile(path.join(PDF_DISK_DIR, `${attId}-${stamp}.pdf`));
    return b.length > 5 && b.subarray(0, 5).toString("latin1") === "%PDF-" ? b : null;
  } catch {
    return null;
  }
}

async function writeDiskPdf(attId: string, stamp: number, pdf: Buffer) {
  try {
    await mkdir(PDF_DISK_DIR, { recursive: true });
    const tmp = path.join(PDF_DISK_DIR, `${attId}-${stamp}.${process.pid}.tmp`);
    await writeFile(tmp, pdf);
    await rename(tmp, path.join(PDF_DISK_DIR, `${attId}-${stamp}.pdf`));
    // Dọn bản cũ của cùng tài liệu và file quá 7 ngày
    const now = Date.now();
    for (const f of await readdir(PDF_DISK_DIR)) {
      if (f === `${attId}-${stamp}.pdf` || !f.endsWith(".pdf")) continue;
      const full = path.join(PDF_DISK_DIR, f);
      const old = f.startsWith(`${attId}-`) || now - (await stat(full)).mtimeMs > 7 * 86_400_000;
      if (old) await rm(full, { force: true });
    }
  } catch {}
}
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getActor();
  if (!actor) return new Response("Unauthorized", { status: 401 });
  if (!(await hasPermissionAsync(actor.userId, actor.role, "contracts.view"))) {
    return new Response("Forbidden", { status: 403 });
  }
  const { id } = await params;

  const scopeWhere = await getCustomerScopeWhere({ userId: actor.userId, role: actor.role });
  const contract = await prisma.contract.findFirst({
    where: { id, deletedAt: null, customer: scopeWhere },
    select: { id: true },
  });
  if (!contract) return new Response("Not found", { status: 404 });

  const sp = new URL(req.url).searchParams;
  const attId = sp.get("att");
  const att = await prisma.attachment.findFirst({
    where: { contractId: id, kind: "CONTRACT", deletedAt: null, ...(attId ? { id: attId } : {}) },
    orderBy: { createdAt: "desc" },
    select: { id: true, storageKey: true, originalName: true, contentType: true, updatedAt: true },
  });
  if (!att?.storageKey) return new Response("Chưa có tài liệu", { status: 404 });

  let buf: Buffer;
  try {
    buf = await loadFile(att.storageKey);
  } catch {
    return new Response("File missing", { status: 404 });
  }

  const name = att.originalName || "hop-dong.docx";
  const ascii = (name.replace(/[^\x20-\x7E]/g, "-") || "hop-dong.docx").replace(/"/g, "");
  const contentType = att.contentType || DOCX;
  const download = sp.get("download") === "1";
  const wantPdf = sp.get("format") === "pdf";

  if (wantPdf) {
    const isWord = /wordprocessingml|msword/.test(contentType) || /\.docx?$/i.test(name);
    // File scan ký tay (PDF hoặc hình ảnh) trả thẳng inline, không cần convert
    if (!isWord) {
      return new Response(new Uint8Array(buf), {
        headers: {
          "Content-Type": contentType,
          "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
          "Cache-Control": "private, max-age=60",
        },
      });
    }

    if (!isDocxToPdfAvailable()) {
      return new Response("Máy chủ chưa cài LibreOffice để dựng bản xem trước PDF — vui lòng tải file .docx.", {
        status: 503,
      });
    }

    const key = `${att.id}:${att.updatedAt.getTime()}`;
    let pdf = pdfCache.get(key);
    if (!pdf) {
      pdf = (await readDiskPdf(att.id, att.updatedAt.getTime())) ?? undefined;
      if (pdf) pdfCache.set(key, pdf);
    }
    if (!pdf) {
      try {
        // Gộp các request trùng (retry/nhiều tab) vào một lần convert
        let job = pdfInflight.get(key);
        if (!job) {
          job = convertDocxToPdf(buf).finally(() => pdfInflight.delete(key));
          pdfInflight.set(key, job);
        }
        pdf = await job;
      } catch (e) {
        return new Response(
          `Không dựng được bản xem trước PDF: ${e instanceof Error ? e.message : "lỗi convert"}`,
          { status: 500 }
        );
      }
      pdfCache.set(key, pdf);
      void writeDiskPdf(att.id, att.updatedAt.getTime(), pdf);
      if (pdfCache.size > PDF_CACHE_MAX) {
        pdfCache.delete(pdfCache.keys().next().value!);
      }
    }

    const pdfName = ascii.replace(/\.docx?$/i, "") + ".pdf";
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${pdfName}"`,
        "Cache-Control": "private, no-cache, must-revalidate",
      },
    });
  }

  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": download ? "private, no-store" : "private, no-cache, must-revalidate",
    },
  });
}

