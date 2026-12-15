import type { InvoiceStatus } from "@prisma/client";
const stages = ["Nháp", "Đã vào sổ"];

export function InvoiceStatusBar({ status }: { status: InvoiceStatus }) {
  const current = status === "DRAFT" ? 0 : 1;

  return <div aria-live="polite" className="max-w-full">
    <ol aria-label="Trạng thái công nợ nội bộ" className="flex rounded-md bg-zinc-100 text-xs dark:bg-zinc-800">
      {stages.map((label, index) => <li
        key={label}
        aria-current={index === current ? "step" : undefined}
        className={`relative flex h-9 w-32 items-center justify-center font-semibold ${index === current ? "text-brand-700 dark:text-brand-400" : "text-zinc-500 dark:text-zinc-400"}`}
      >
        <svg aria-hidden="true" viewBox="0 0 100 36" preserveAspectRatio="none" className={`absolute inset-0 h-full w-full ${index === current ? "fill-brand-50 stroke-brand-600 dark:fill-brand-950 dark:stroke-brand-400" : "fill-transparent stroke-transparent"}`}>
          <path d={index === 0 ? "M3 1 H85 L99 18 L85 35 H3 Q1 35 1 33 V3 Q1 1 3 1 Z" : "M1 1 H97 Q99 1 99 3 V33 Q99 35 97 35 H1 L15 18 Z"} />
        </svg>
        <span className="relative px-3">{label}</span>
      </li>)}
    </ol>
  </div>;
}
