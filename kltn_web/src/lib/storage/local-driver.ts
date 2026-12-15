import "server-only";
import { mkdir, writeFile, readFile, unlink, access } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { join, dirname } from "node:path";

function getLocalBaseDir(): string {
  const customDir = process.env.STORAGE_LOCAL_DIR;
  if (customDir) {
    return join(process.cwd(), customDir);
  }
  return join(process.cwd(), "storage");
}

export async function saveFileLocal(buffer: Buffer, storageKey: string): Promise<void> {
  const fullPath = join(getLocalBaseDir(), storageKey);
  await mkdir(dirname(fullPath), { recursive: true });
  await writeFile(fullPath, buffer);
}

export async function loadFileLocal(storageKey: string, options?: { signal?: AbortSignal }): Promise<Buffer> {
  options?.signal?.throwIfAborted();
  const fullPath = join(getLocalBaseDir(), storageKey);
  return readFile(fullPath, { signal: options?.signal });
}

export async function deleteFileLocal(storageKey: string): Promise<void> {
  const fullPath = join(getLocalBaseDir(), storageKey);
  try {
    await unlink(fullPath);
  } catch (err: unknown) {
    // Nếu file không tồn tại thì bỏ qua lỗi xóa
    if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") {
      return;
    }
    throw err;
  }
}

export async function fileExistsLocal(storageKey: string): Promise<boolean> {
  const fullPath = join(getLocalBaseDir(), storageKey);
  try {
    await access(fullPath);
    return true;
  } catch {
    return false;
  }
}

export function streamFileLocal(storageKey: string): ReadableStream<Uint8Array> {
  return Readable.toWeb(createReadStream(join(getLocalBaseDir(), storageKey))) as ReadableStream<Uint8Array>;
}
