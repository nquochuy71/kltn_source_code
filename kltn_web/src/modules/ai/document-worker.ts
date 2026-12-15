import "server-only";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { AppError, ValidationError } from "@/lib/errors";
import { AiExtractedDocumentSchema, type AiDocumentMetadata, type AiExtractedDocument } from "./document-schema";
import { KnowledgePdfResultSchema } from "./knowledge-ingestion-schema";

export const AI_DOCUMENT_WORKER_LIMITS = Object.freeze({
  concurrency: 2, timeoutMs: 120_000, heapMb: 256, rssBytes: 512 * 1024 * 1024,
});

export interface AiDocumentExtractionOptions {
  signal?: AbortSignal;
  onStatus?: (message: string) => void;
}

const WorkerMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("result"), document: z.unknown() }).strict(),
  z.object({ type: z.literal("status"), message: z.string().min(1).max(200) }).strict(),
  z.object({ type: z.literal("memory"), rss: z.number().int().nonnegative() }).strict(),
  z.object({ type: z.literal("error"), message: z.string().min(1).max(500), code: z.enum(["VALIDATION", "OCR_UNAVAILABLE"]) }).strict(),
]);

// Shared across route bundles and development hot reloads in the SAME Node process.
const registry = globalThis as unknown as Record<symbol, { active: number } | undefined>;
const admission = registry[Symbol.for("kltn.ai.documentWorkerAdmission")] ??= { active: 0 };

/** Do not pass DB URLs, tokens, NODE_OPTIONS or application configuration into parsers. */
export function aiDocumentWorkerEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { NODE_ENV: "production", TZ: "UTC" };
  for (const key of ["SystemRoot", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL"]) {
    if (source[key]) environment[key] = source[key];
  }
  return environment;
}

function execRss(file: string, args: string[]): Promise<number | null> {
  return new Promise((resolve) => {
    execFile(file, args, {
      windowsHide: true, timeout: 1_500, maxBuffer: 1_024, env: aiDocumentWorkerEnvironment(process.env),
    }, (error, stdout) => {
      const value = Number(stdout.trim());
      resolve(!error && Number.isFinite(value) && value > 0 ? value : null);
    });
  });
}

/** Best-effort OS RSS polling also catches blocking JS/native work; not an OS memory sandbox. */
async function readWorkerRss(pid: number): Promise<number | null> {
  if (process.platform === "linux") {
    try {
      const status = await readFile(`/proc/${pid}/status`, "utf8");
      const kb = /^VmRSS:\s+(\d+)\s+kB$/m.exec(status)?.[1];
      return kb ? Number(kb) * 1024 : null;
    } catch { return null; }
  }
  if (process.platform === "win32") {
    const systemRoot = process.env.SystemRoot ?? process.env.SYSTEMROOT ?? "C:\\Windows";
    return execRss(path.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), [
      "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command",
      `(Get-Process -Id ${pid} -ErrorAction Stop).WorkingSet64`,
    ]);
  }
  const kb = await execRss("/bin/ps", ["-o", "rss=", "-p", String(pid)]);
  return kb === null ? null : kb * 1024;
}

export async function runAiDocumentWorker(
  buffer: Buffer,
  metadata: AiDocumentMetadata,
  options: AiDocumentExtractionOptions = {},
): Promise<AiExtractedDocument> {
  return runIsolatedDocumentWorker(buffer, metadata, AiExtractedDocumentSchema, options);
}

export async function runKnowledgePdfWorker(buffer: Buffer, name: string, pageNumber?: number, options: AiDocumentExtractionOptions = {}) {
  return runIsolatedDocumentWorker(buffer, { name, size: buffer.length, format: "pdf", warnings: [] },
    KnowledgePdfResultSchema, options, { kind: "knowledge-pdf", pageNumber });
}

async function runIsolatedDocumentWorker<T extends { name: string; size: number; format: string }>(
  buffer: Buffer, metadata: AiDocumentMetadata, schema: z.ZodType<T>, options: AiDocumentExtractionOptions,
  task?: { kind: "knowledge-pdf"; pageNumber?: number },
): Promise<T> {
  options.signal?.throwIfAborted();
  // Bound admission instead of an unbounded in-memory queue of 10 MB uploads.
  if (admission.active >= AI_DOCUMENT_WORKER_LIMITS.concurrency) {
    throw new AppError("DOCUMENT_BUSY", "Hệ thống đang xử lý nhiều tệp. Vui lòng thử lại sau.", 429);
  }
  admission.active++;
  let taskDirectory: string | undefined;
  try {
    taskDirectory = await mkdtemp(path.join(tmpdir(), "ai-document-"));
    options.signal?.throwIfAborted();
    const environment = { ...aiDocumentWorkerEnvironment(process.env), AI_DOCUMENT_TEMP_DIR: taskDirectory };
    return await new Promise<T>((resolve, reject) => {
      let child: ChildProcess;
      try {
        child = spawn(process.execPath, [`--max-old-space-size=${AI_DOCUMENT_WORKER_LIMITS.heapMb}`, path.join(process.cwd(), "scripts", "ai-document-worker.mjs")], {
          env: environment, serialization: "advanced",
          stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true,
        });
      } catch {
        reject(new AppError("DOCUMENT_WORKER_FAILED", "Không khởi tạo được tiến trình đọc tệp.", 503));
        return;
      }
      let outcome: { document: T } | { error: unknown } | undefined;
      let completed = false;
      let polling = false;
      const settleOnExit = () => {
        if (completed) return;
        completed = true;
        clearTimeout(deadline); clearInterval(memoryPoll);
        options.signal?.removeEventListener("abort", cancel);
        if (outcome && "document" in outcome) resolve(outcome.document);
        else reject(outcome && "error" in outcome ? outcome.error
          : new AppError("DOCUMENT_WORKER_FAILED", "Tiến trình đọc tệp đã dừng bất thường. Vui lòng thử lại với tệp nhỏ hơn.", 422));
      };
      const stop = (error: unknown) => {
        if (outcome) return;
        outcome = { error };
        child.kill("SIGKILL");
      };
      const cancel = () => stop(options.signal?.reason ?? new DOMException("Đã hủy xử lý tệp.", "AbortError"));
      const deadline = setTimeout(() => stop(new AppError("DOCUMENT_TIMEOUT", task
        ? "Đọc/OCR trang vượt quá 120 giây. Kiểm tra bản gốc rồi thử lại trang này."
        : "Đọc/OCR tệp vượt quá 120 giây. Vui lòng chia nhỏ tệp hoặc dùng ảnh rõ hơn.", 408)), AI_DOCUMENT_WORKER_LIMITS.timeoutMs);
      const memoryPoll = setInterval(async () => {
        if (polling || outcome || !child.pid) return;
        polling = true;
        try {
          const rss = await readWorkerRss(child.pid);
          if (rss !== null && rss > AI_DOCUMENT_WORKER_LIMITS.rssBytes) {
            stop(new AppError("DOCUMENT_MEMORY_LIMIT", "Tệp cần quá nhiều bộ nhớ để xử lý. Vui lòng chia nhỏ hoặc xuất lại tệp.", 422));
          }
        } finally { polling = false; }
      }, 2_000);
      options.signal?.addEventListener("abort", cancel, { once: true });
      child.once("exit", settleOnExit);
      child.once("error", () => {
        stop(new AppError("DOCUMENT_WORKER_FAILED", "Không khởi tạo được tiến trình đọc tệp.", 503));
        if (!child.pid) settleOnExit();
      });
      child.on("message", (raw: unknown) => {
        if (outcome) return;
        const message = WorkerMessageSchema.safeParse(raw);
        if (!message.success) {
          stop(new AppError("DOCUMENT_WORKER_PROTOCOL", "Tiến trình đọc tệp trả về kết quả không hợp lệ.", 502));
          return;
        }
        const value = message.data;
        if (value.type === "status") {
          try { options.onStatus?.(value.message); }
          catch { stop(new AppError("DOCUMENT_STATUS_FAILED", "Đã dừng đọc tệp vì kết nối nhận kết quả bị gián đoạn.", 499)); }
          return;
        }
        if (value.type === "memory") {
          if (value.rss > AI_DOCUMENT_WORKER_LIMITS.rssBytes) stop(new AppError("DOCUMENT_MEMORY_LIMIT", "Tệp cần quá nhiều bộ nhớ để xử lý. Vui lòng chia nhỏ hoặc xuất lại tệp.", 422));
          return;
        }
        if (value.type === "error") {
          stop(value.code === "OCR_UNAVAILABLE"
            ? new AppError(value.code, value.message, 503) : new ValidationError(value.message));
          return;
        }
        const parsed = schema.safeParse(value.document);
        if (!parsed.success || parsed.data.name !== metadata.name || parsed.data.size !== metadata.size || parsed.data.format !== metadata.format) {
          stop(new AppError("DOCUMENT_WORKER_PROTOCOL", "Tiến trình đọc tệp trả về kết quả không hợp lệ.", 502));
          return;
        }
        outcome = { document: parsed.data };
        child.kill("SIGKILL"); // Terminate the process and its worker threads before releasing admission.
      });
      if (options.signal?.aborted) cancel();
      else child.send({ type: "extract", metadata, buffer, ...(task ? { task } : {}) }, (error) => {
        if (error) stop(new AppError("DOCUMENT_WORKER_FAILED", "Không gửi được dữ liệu tới tiến trình đọc tệp.", 503));
      });
    });
  } finally {
    try {
      // Only this task's freshly created temporary directory. Never delete a computed broad path.
      if (taskDirectory && path.dirname(path.resolve(taskDirectory)) === path.resolve(tmpdir())
        && path.basename(taskDirectory).startsWith("ai-document-")) {
        await rm(taskDirectory, { recursive: true, force: true });
      }
    } finally { admission.active--; }
  }
}
