import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";

const numbers = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });
const vietnamClock = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" });
export const number = (value: number | null) => value === null ? "—" : numbers.format(value);
export const rate = (value: number | null) => value === null ? "—" : number(value) + "%";
export const hours = (value: number | null) => value === null ? "—" : number(value) + " giờ";
export const time = (value: string) => vietnamClock.format(new Date(value));

export function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  return <details className="group/disclosure rounded-xl border border-zinc-200 bg-white">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-brand-700 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-500 [&::-webkit-details-marker]:hidden">
      {title}<ChevronDown aria-hidden className="size-4 shrink-0 group-open/disclosure:rotate-180" />
    </summary>
    <div className="border-t border-zinc-100 px-4 py-4">{children}</div>
  </details>;
}

export function Facts({ title, entries }: { title: string; entries: { label: string; value: ReactNode }[] }) {
  const visible = entries.filter(entry => entry.value != null);
  if (!visible.length) return null;
  return <div className="min-w-0">
    <h3 className="mb-1 text-sm font-semibold text-zinc-900">{title}</h3>
    <dl className="divide-y divide-zinc-100 text-sm">
      {visible.map(({ label, value }) => <div key={label} className="flex items-baseline justify-between gap-3 py-1.5">
        <dt className="text-zinc-600">{label}</dt><dd className="shrink-0 font-medium text-zinc-900">{value}</dd>
      </div>)}
    </dl>
  </div>;
}

export function Section({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return <section id={id} className="scroll-mt-6 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5">
    <h2 className="mb-4 text-lg font-semibold tracking-tight text-zinc-950">{title}</h2>
    {children}
  </section>;
}

export function ReportTable({ headers, children }: { headers: string[]; children: ReactNode }) {
  return <div className="overflow-x-auto rounded-lg border border-zinc-200">
    <table className="w-full min-w-max border-collapse text-sm tabular-nums">
      <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-xs font-semibold text-zinc-700">
        <tr>{headers.map(header => <th scope="col" key={header} className="px-3 py-2.5">{header}</th>)}</tr>
      </thead>
      <tbody className="divide-y divide-zinc-100 [&_td]:px-3 [&_td]:py-2.5">{children}</tbody>
    </table>
  </div>;
}
