import Link from "next/link";
import { redirect } from "next/navigation";
import { getActor } from "@/lib/actor";
import { hasPermissionAsync } from "@/lib/rbac";
import { templateCards } from "@/modules/doc-template/data";
import { DocTemplateManager } from "@/modules/doc-template/DocTemplateManager";

export default async function QuoteTemplatesPage() {
  const actor = await getActor();
  if (!actor) redirect("/login");
  if (actor.role !== "CEO" && !await hasPermissionAsync(actor.userId, actor.role, "sales.view")) redirect("/sales");

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Mẫu báo giá dịch vụ</h1>
        <Link className="text-brand-700 hover:underline" href="/sales">Về danh sách bán hàng</Link>
      </div>
      <DocTemplateManager templates={await templateCards("quote")} />
    </div>
  );
}
