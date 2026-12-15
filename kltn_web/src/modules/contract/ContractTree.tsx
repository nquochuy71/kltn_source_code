import Link from "next/link";
import { formatCurrency } from "@/lib/format";
import { CONTRACT_STATUS_LABEL } from "./constants";
import type { FamilyNode } from "./service";
import { cn } from "@/lib/utils";

export function ContractTree({ nodes, rootId, currentId }: { nodes: FamilyNode[]; rootId: string; currentId: string }) {
  const root = nodes.find((n) => n.id === rootId);
  if (!root) return null;

  function render(node: FamilyNode) {
    const kids = nodes.filter((n) => n.parentContractId === node.id);
    const isCurrent = node.id === currentId;
    return (
      <li key={node.id} className="py-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/contracts/${node.id}`}
            className={cn(
              "text-xs font-semibold px-2 py-1 rounded-lg transition-colors border",
              isCurrent 
                ? "bg-brand-50 border-brand-200 text-brand-600 dark:bg-brand-950/20 dark:border-brand-900/50 dark:text-brand-400" 
                : "border-transparent text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900"
            )}
          >
            {node.contractCode || "(Chưa đặt số HĐ)"}
          </Link>
          <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
            {node.docType === "PHU_LUC" ? "Phụ lục" : "HĐ"}
          </span>
          <span className="inline-flex items-center rounded-md bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
            {CONTRACT_STATUS_LABEL[node.status ?? "DRAFT"] ?? node.status}
          </span>
          {node.grossFee != null && (
            <span className="text-xs font-mono font-bold text-zinc-500 tabular-nums">
              {formatCurrency(node.grossFee)}
            </span>
          )}
        </div>
        {kids.length > 0 && (
          <ul className="ml-4 border-l border-zinc-200 dark:border-zinc-800 pl-4 space-y-1">
            {kids.map(render)}
          </ul>
        )}
      </li>
    );
  }

  return <ul className="space-y-1">{render(root)}</ul>;
}
