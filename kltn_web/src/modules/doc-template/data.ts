import "server-only";
import { templatesForOwner, type TemplateOwner } from "@/lib/doc-template/catalog";
import { listTemplateStates } from "@/lib/doc-template/store";
import type { TemplateCardData } from "./DocTemplateManager";

export async function templateCards(owner: TemplateOwner = "contract"): Promise<TemplateCardData[]> {
  const defs = templatesForOwner(owner);
  const states = await listTemplateStates(defs.map((d) => d.key));
  return defs.map((d) => {
    const s = states[d.key];
    return {
      key: d.key,
      label: d.label,
      desc: d.desc,
      required: d.required,
      vars: d.vars,
      current: s?.current
        ? {
            fileName: s.current.fileName,
            uploadedAt: s.current.uploadedAt,
            uploadedByName: s.current.uploadedByName,
            size: s.current.size,
          }
        : null,
      history: (s?.history ?? []).map((h) => ({
        fileName: h.fileName,
        uploadedAt: h.uploadedAt,
        uploadedByName: h.uploadedByName,
        size: h.size,
      })),
    };
  });
}
