import { getActor, type Actor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { hasPermissionAsync } from "@/lib/rbac";
import { templateByKey, type TemplateDef } from "@/lib/doc-template/catalog";
import { extractPlaceholders, isDocxBuffer } from "@/lib/doc-template/scan";
import { validateTemplate, describeIssues } from "@/lib/doc-template/validate";
import { renderCheck } from "@/lib/doc-template/render-check";
import {
  getTemplateState,
  resolveTemplateBuffer,
  restoreDefault,
  rollbackTemplate,
  saveTemplate,
  staticTemplateBuffer,
} from "@/lib/doc-template/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX = 10 * 1024 * 1024; // 10MB
const DOCX_CT = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function isZipBuffer(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b;
}

type Gate = { actor: Actor; def: TemplateDef } | { error: Response };

async function gate(keyParam: string, write = false): Promise<Gate> {
  const def = templateByKey(keyParam);
  if (!def) return { error: new Response("Không tìm thấy mẫu biểu", { status: 404 }) };
  const actor = await getActor();
  if (!actor) return { error: new Response("Unauthorized", { status: 401 }) };

  if (def.owner === "quote") {
    const allowed = actor.role === "CEO" || await hasPermissionAsync(actor.userId, actor.role, write ? "sales.edit" : "sales.view");
    return allowed ? { actor, def } : { error: new Response("Forbidden", { status: 403 }) };
  }

  const isBoss = actor.role === "CEO" || actor.role === "MANAGER";
  const perm = write ? "contracts.edit" : "contracts.view";
  const hasPerm = (await hasPermissionAsync(actor.userId, actor.role, perm)) ||
    (await hasPermissionAsync(actor.userId, actor.role, "contracts.docx"));

  if (!isBoss && !hasPerm) {
    return { error: new Response("Forbidden", { status: 403 }) };
  }

  return { actor, def };
}

async function actorName(actor: Actor): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: actor.userId },
    select: { name: true },
  });
  return user?.name ?? "Người dùng";
}

/// GET ?variant=default -> Tải file mẫu GỐC; mặc định -> Tải file mẫu ĐANG DÙNG
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const g = await gate(key, false);
  if ("error" in g) return g.error;

  const wantDefault = new URL(req.url).searchParams.get("variant") === "default";
  const buf = wantDefault ? staticTemplateBuffer(g.def) : await resolveTemplateBuffer(g.def.key);
  const name = `${g.def.key}${wantDefault ? "-goc" : ""}.docx`;

  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": DOCX_CT,
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}

/// POST: Tải lên mẫu mới (kèm multipart `file`); ?dryRun=1 để kiểm tra; ?rollback=<i> để quay lui
export async function POST(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const g = await gate(key, true);
  if ("error" in g) return g.error;
  const { actor, def } = g;
  const url = new URL(req.url);

  const rollbackIdx = url.searchParams.get("rollback");
  if (rollbackIdx !== null) {
    try {
      const state = await rollbackTemplate(def.key, Number(rollbackIdx));
      await audit({
        userId: actor.userId,
        action: "doc_template.rollback",
        entityType: "DocTemplate",
        entityId: def.key,
        detail: `Quay lui về phiên bản ${state.current?.fileName ?? "(bản gốc)"} (${state.current?.uploadedAt ?? "-"})`,
      });
      return Response.json({ ok: true, state });
    } catch (e) {
      return Response.json(
        { ok: false, message: e instanceof Error ? e.message : "Không thể quay lui phiên bản" },
        { status: 400 }
      );
    }
  }

  const fd = await req.formData();
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return Response.json({ ok: false, message: "Chưa chọn tệp tin." }, { status: 400 });
  }
  if (file.size > MAX) {
    return Response.json({ ok: false, message: "Tệp tin vượt quá dung lượng cho phép (tối đa 10MB)." }, { status: 413 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (!isZipBuffer(buffer) || !isDocxBuffer(buffer)) {
    return Response.json(
      { ok: false, message: "Tệp không phải định dạng Microsoft Word .docx hợp lệ." },
      { status: 400 }
    );
  }

  const result = validateTemplate(extractPlaceholders(buffer), def);
  const render = renderCheck(def, buffer);
  const messages = describeIssues(result, def);
  if (!render.ok) {
    messages.unshift(...render.errors.map((e) => `Không kết xuất thử nghiệm được: ${e}`));
  }

  const blocked = result.blocked || !render.ok;
  const payload = {
    unknown: result.unknown,
    missingRequired: result.missingRequired,
    structural: result.structural,
    renderErrors: render.ok ? [] : render.errors,
    tagCount: result.tagCount,
    messages,
    blocked,
    fileName: file.name,
    size: buffer.length,
  };

  if (url.searchParams.get("dryRun") === "1") {
    return Response.json({ ok: !blocked, dryRun: true, ...payload });
  }
  if (blocked) {
    return Response.json({ ok: false, ...payload }, { status: 422 });
  }

  const state = await saveTemplate({
    key: def.key,
    buffer,
    fileName: file.name,
    userName: await actorName(actor),
  });

  await audit({
    userId: actor.userId,
    action: "doc_template.update",
    entityType: "DocTemplate",
    entityId: def.key,
    detail: `${file.name} · ${Math.round(buffer.length / 1024)}KB · ${result.tagCount} thẻ${
      result.missingRequired.length ? ` · thiếu: ${result.missingRequired.join(", ")}` : ""
    }`,
  });

  return Response.json({ ok: true, state, ...payload });
}

/// DELETE: Khôi phục mẫu về bản mặc định gốc của hệ thống
export async function DELETE(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const g = await gate(key, true);
  if ("error" in g) return g.error;

  const had = await getTemplateState(g.def.key);
  await restoreDefault(g.def.key);
  await audit({
    userId: g.actor.userId,
    action: "doc_template.restore",
    entityType: "DocTemplate",
    entityId: g.def.key,
    detail: had?.current ? `Khôi phục về mẫu gốc từ bản ${had.current.fileName}` : "Đang dùng mẫu gốc",
  });

  return Response.json({ ok: true });
}
