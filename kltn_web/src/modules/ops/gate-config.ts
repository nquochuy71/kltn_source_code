import "server-only";
import { prisma } from "@/lib/db";

/**
 * CV-005 (cấu hình mở): Cửa khóa giai đoạn — kiểm soát tiến độ toàn hệ thống.
 *
 * Cơ chế mở: cấu hình được lưu trong `SystemSetting` (key-value) thay vì hardcode.
 * Thiếu key ⇒ mặc định TẮT (không chặn) để hệ thống luôn khởi động được.
 *
 * KEY_ENABLED: BẬT/TẮT toàn bộ cơ chế Gate cho toàn hệ thống.
 * KEY_PER_CATEGORY: cấu hình bật/tắt riêng theo từng danh mục (JSON {[categoryId]: boolean}).
 */
const KEY_GATE_ENABLED = "gate.enabled";          // "true" | "false" (mặc định: "false")
const KEY_GATE_PER_CAT  = "gate.perCategory";     // JSON string {[categoryId]: boolean}

export interface GateConfig {
  /** Bật/tắt toàn bộ cơ chế cửa khóa */
  enabled: boolean;
  /**
   * Cấu hình riêng theo danh mục. Nếu một danh mục không có entry ⇒ dùng `enabled` mặc định.
   * VD: { "clxxx123": true, "clyyy456": false }
   */
  perCategory: Record<string, boolean>;
}

/** Đọc cấu hình Gate từ SystemSetting — cache trong request */
export async function getGateConfig(): Promise<GateConfig> {
  const rows = await prisma.systemSetting.findMany({
    where: { key: { in: [KEY_GATE_ENABLED, KEY_GATE_PER_CAT] } },
  });
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const rawEnabled = map.get(KEY_GATE_ENABLED);
  // Mặc định BẬT cơ chế Gate (true) để các Stage tuân thủ quy trình SOP chuẩn
  // Chỉ tắt khi có cấu hình chủ động "false"
  const enabled = rawEnabled === undefined ? true : rawEnabled === "true";
  let perCategory: Record<string, boolean> = {};
  try {
    perCategory = JSON.parse(map.get(KEY_GATE_PER_CAT) ?? "{}");
  } catch {
    perCategory = {};
  }

  return { enabled, perCategory };
}

/** Bật/tắt cơ chế Gate toàn hệ thống */
export async function setGateEnabled(enabled: boolean): Promise<void> {
  await prisma.systemSetting.upsert({
    where: { key: KEY_GATE_ENABLED },
    create: { key: KEY_GATE_ENABLED, value: String(enabled) },
    update: { value: String(enabled) },
  });
}

/**
 * Bật/tắt cơ chế Gate riêng cho một danh mục cụ thể.
 * Nếu `enabled = null` ⇒ xóa cấu hình riêng, dùng mặc định toàn hệ thống.
 */
export async function setCategoryGateEnabled(categoryId: string, enabled: boolean | null): Promise<void> {
  const current = (await getGateConfig()).perCategory;
  if (enabled === null) {
    delete current[categoryId];
  } else {
    current[categoryId] = enabled;
  }
  await prisma.systemSetting.upsert({
    where: { key: KEY_GATE_PER_CAT },
    create: { key: KEY_GATE_PER_CAT, value: JSON.stringify(current) },
    update: { value: JSON.stringify(current) },
  });
}

/**
 * Kiểm tra Gate có BẬT cho danh mục cụ thể không.
 * Ưu tiên: cấu hình riêng của danh mục → cấu hình toàn hệ thống.
 */
export function isGateEnabledForCategory(cfg: GateConfig, categoryId: string | null | undefined): boolean {
  if (!categoryId) return cfg.enabled;
  if (categoryId in cfg.perCategory) return cfg.perCategory[categoryId];
  return cfg.enabled;
}

/**
 * Lấy các template ID có `isGate = true` — suy từ DB, không hardcode.
 * Trả về Set<templateId> để tra cứu O(1).
 */
export async function getGateTemplateIds(): Promise<Set<string>> {
  const rows = await prisma.taskTemplate.findMany({
    where: { isGate: true, active: true },
    select: { id: true },
  });
  return new Set(rows.map((r) => r.id));
}

/**
 * Lấy map [stageOrder]: enforcePrevGate cho một danh mục quy trình (hoặc tất cả nếu không truyền).
 */
export async function getStageEnforceGateMap(
  categoryId?: string | null
): Promise<Record<number, boolean>> {
  const where = categoryId ? { categoryId, active: true } : { active: true };
  const stages = await prisma.taskStage.findMany({
    where,
    select: { order: true, enforcePrevGate: true },
  });
  const out: Record<number, boolean> = {};
  for (const s of stages) {
    out[s.order] = s.enforcePrevGate;
  }
  return out;
}

/**
 * Lấy map [categoryId]: Record<stageOrder, boolean> cho nhiều danh mục (phục vụ Kanban / bảng tổng hợp).
 */
export async function getStagesEnforceGateByCategories(
  categoryIds: string[]
): Promise<Map<string, Record<number, boolean>>> {
  if (!categoryIds.length) return new Map();
  const stages = await prisma.taskStage.findMany({
    where: { categoryId: { in: categoryIds }, active: true },
    select: { categoryId: true, order: true, enforcePrevGate: true },
  });
  const map = new Map<string, Record<number, boolean>>();
  for (const s of stages) {
    if (!map.has(s.categoryId)) map.set(s.categoryId, {});
    map.get(s.categoryId)![s.order] = s.enforcePrevGate;
  }
  return map;
}
