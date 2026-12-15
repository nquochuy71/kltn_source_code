import { assertResourcePermission } from "@/lib/access-policy";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { loadFile } from "@/lib/storage";
import { assertAiDomainAccess, type AiAccessContext } from "./permissions";
import { getAiReadResourceDefinition } from "./resource-registry";
import { AiDomainSchema } from "./schema";
import { AiExportFormatSchema, AI_EXPORT_CONTENT_TYPES } from "./export-format";

/** Same owner and live permissions apply to web downloads and mobile downloads. */
export async function loadAiExportDownload(access: AiAccessContext, id: string) {
  const exported = await prisma.aiExportFile.findFirst({ where: { id, userId: access.userId, conversation: { deletedAt: null } } });
  if (!exported) throw new NotFoundError("Không tìm thấy tệp xuất.");
  const format = AiExportFormatSchema.safeParse(exported.format);
  if (!format.success || exported.contentType !== AI_EXPORT_CONTENT_TYPES[format.data]) throw new ValidationError("Định dạng tệp không được hỗ trợ.");
  const definition = getAiReadResourceDefinition(exported.resource);
  if (definition) {
    assertAiDomainAccess(access, definition.domain);
    assertResourcePermission(access, definition.policyResource, "read");
  } else {
    const domain = exported.resource.startsWith("document:") ? AiDomainSchema.safeParse(exported.resource.slice(9)) : null;
    if (!domain?.success || domain.data === "out_of_scope") throw new ValidationError("Nguồn tệp không được hỗ trợ.");
    assertAiDomainAccess(access, domain.data);
  }
  let buffer: Buffer;
  try { buffer = await loadFile(exported.storageKey); }
  catch { throw new NotFoundError("Tệp không còn tồn tại."); }
  await audit({ userId: access.userId, action: "ai.export.download", entityType: "AiExportFile", entityId: exported.id });
  return { buffer, name: exported.originalName, contentType: exported.contentType };
}
