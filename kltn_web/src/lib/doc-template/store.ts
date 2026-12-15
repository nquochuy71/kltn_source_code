import "server-only";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/db";
import { saveFile, loadFile } from "@/lib/storage";
import { templateByKey, type TemplateDef } from "./catalog";

// Lưu trữ & Quản lý mẫu .docx do người dùng tùy chỉnh tải lên.
// Dùng bảng SystemSetting (key/value) sẵn có với tiền tố "doc_template:<key>".
// File mẫu lưu trong Storage chung của hệ thống (ngoài mã nguồn) -> không mất khi deploy.
//
// NGUYÊN TẮC SỐNG CÒN: Mọi truy vấn đọc mẫu đều TỰ ĐỘNG RƠI VỀ file gốc trong public/templates
// nếu cấu hình chưa có hoặc file tùy chỉnh bị lỗi.

const KEY_PREFIX = "doc_template:";
const MAX_HISTORY = 5;

export type TemplateVersion = {
  storageKey: string;
  fileName: string;
  size: number;
  uploadedAt: string;
  uploadedByName: string;
};

export type TemplateState = {
  current: TemplateVersion | null;
  history: TemplateVersion[];
};

export function staticTemplateBuffer(def: TemplateDef): Buffer {
  return fs.readFileSync(path.join(process.cwd(), "public", "templates", def.staticFile));
}

async function readState(key: string): Promise<TemplateState | null> {
  const row = await prisma.systemSetting.findUnique({
    where: { key: KEY_PREFIX + key },
    select: { value: true },
  });
  if (!row?.value) return null;
  try {
    const parsed = JSON.parse(row.value) as TemplateState;
    return parsed ? { current: parsed.current ?? null, history: parsed.history ?? [] } : null;
  } catch {
    return null; // Cấu hình lỗi -> coi như chưa tùy chỉnh, rơi về mẫu gốc
  }
}

async function writeState(key: string, state: TemplateState | null): Promise<void> {
  if (!state || (!state.current && state.history.length === 0)) {
    await prisma.systemSetting.deleteMany({ where: { key: KEY_PREFIX + key } });
    return;
  }
  const value = JSON.stringify(state);
  await prisma.systemSetting.upsert({
    where: { key: KEY_PREFIX + key },
    create: { key: KEY_PREFIX + key, value },
    update: { value },
  });
}

export const getTemplateState = readState;

export async function listTemplateStates(keys: string[]): Promise<Record<string, TemplateState | null>> {
  const rows = await prisma.systemSetting.findMany({
    where: { key: { in: keys.map((k) => KEY_PREFIX + k) } },
    select: { key: true, value: true },
  });
  const out: Record<string, TemplateState | null> = Object.fromEntries(keys.map((k) => [k, null]));
  for (const r of rows) {
    const k = r.key.slice(KEY_PREFIX.length);
    try {
      const parsed = JSON.parse(r.value) as TemplateState;
      if (parsed) out[k] = { current: parsed.current ?? null, history: parsed.history ?? [] };
    } catch {
      // Bỏ qua lỗi json
    }
  }
  return out;
}

/// Lấy Buffer mẫu ĐANG DÙNG: bản tùy chỉnh nếu có, ngược lại rơi về mẫu gốc
export async function resolveTemplateBuffer(key: string): Promise<Buffer> {
  const def = templateByKey(key);
  if (!def) throw new Error(`Loại mẫu không hợp lệ: ${key}`);
  const state = await readState(key).catch(() => null);
  if (state?.current) {
    try {
      return await loadFile(state.current.storageKey);
    } catch {
      // File tùy chỉnh lỗi/mất -> tự động fallback về mẫu gốc
    }
  }
  return staticTemplateBuffer(def);
}

/// Buffer + Dấu phiên bản để kiểm soát cache
export async function resolveTemplateWithStamp(key: string): Promise<{ buffer: Buffer; stamp: string }> {
  const def = templateByKey(key);
  if (!def) throw new Error(`Loại mẫu không hợp lệ: ${key}`);
  const state = await readState(key).catch(() => null);
  if (state?.current) {
    try {
      return { buffer: await loadFile(state.current.storageKey), stamp: state.current.uploadedAt };
    } catch {
      // Rơi về mẫu gốc
    }
  }
  return { buffer: staticTemplateBuffer(def), stamp: "default" };
}

export async function saveTemplate(args: {
  key: string;
  buffer: Buffer;
  fileName: string;
  userName: string;
}): Promise<TemplateState> {
  const { storageKey } = await saveFile(
    args.buffer,
    args.fileName.endsWith(".docx") ? args.fileName : `${args.fileName}.docx`
  );
  const prev = await readState(args.key);
  const version: TemplateVersion = {
    storageKey,
    fileName: args.fileName,
    size: args.buffer.length,
    uploadedAt: new Date().toISOString(),
    uploadedByName: args.userName,
  };
  // Bản hiện tại bị đẩy xuống đầu lịch sử; giữ tối đa 5 bản để quay lui
  const history = (prev?.current ? [prev.current, ...prev.history] : prev?.history ?? []).slice(0, MAX_HISTORY);
  const state: TemplateState = { current: version, history };
  await writeState(args.key, state);
  return state;
}

/// Khôi phục về mẫu gốc của hệ thống. Bản vừa bỏ vẫn được đưa vào lịch sử để có thể lấy lại
export async function restoreDefault(key: string): Promise<void> {
  const cur = await readState(key);
  if (!cur) return;
  const history = (cur.current ? [cur.current, ...cur.history] : cur.history).slice(0, MAX_HISTORY);
  await writeState(key, { current: null, history });
}

/// Quay lui về một bản trong lịch sử
export async function rollbackTemplate(key: string, index: number): Promise<TemplateState> {
  const cur = await readState(key);
  if (!cur || cur.history.length === 0) throw new Error("Chưa có phiên bản cũ nào để quay lui.");
  const target = cur.history[index];
  if (!target) throw new Error("Không tìm thấy phiên bản cần quay lui.");
  const rest = cur.history.filter((_, i) => i !== index);
  const state: TemplateState = {
    current: target,
    history: (cur.current ? [cur.current, ...rest] : rest).slice(0, MAX_HISTORY),
  };
  await writeState(key, state);
  return state;
}
