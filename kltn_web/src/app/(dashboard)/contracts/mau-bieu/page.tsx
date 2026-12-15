import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, FileCheck2 } from "lucide-react";
import { requireActor } from "@/lib/actor";
import { hasPermissionAsync } from "@/lib/rbac";
import { templateCards } from "@/modules/doc-template/data";
import { DocTemplateManager } from "@/modules/doc-template/DocTemplateManager";

export const metadata = {
  title: "Mẫu biểu hợp đồng & Phụ lục | DHP CRM",
};

export default async function ContractTemplatesPage() {
  const actor = await requireActor();
  const isManager = actor.role === "CEO" || actor.role === "MANAGER";
  const hasPerm =
    (await hasPermissionAsync(actor.userId, actor.role, "contracts.view")) ||
    (await hasPermissionAsync(actor.userId, actor.role, "contracts.docx"));

  if (!isManager && !hasPerm) {
    redirect("/contracts");
  }

  const templates = await templateCards("contract");

  return (
    <div className="space-y-6 max-w-6xl mx-auto w-full">
      {/* Tiêu đề & Điều hướng */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-zinc-500 dark:text-zinc-400">
              <FileCheck2 className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 md:text-2xl font-display">
                Mẫu biểu hợp đồng & Phụ lục dịch vụ
              </h1>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Tự quản trị và cập nhật 4 mẫu file Word chuẩn (.docx) cho Hợp đồng và Phụ lục — áp dụng ngay cho các hợp đồng tạo sau đó.
              </p>
            </div>
          </div>
        </div>

        <Link
          href="/contracts"
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors shadow-2xs"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Về danh sách hợp đồng
        </Link>
      </div>

      <DocTemplateManager templates={templates} />
    </div>
  );
}
