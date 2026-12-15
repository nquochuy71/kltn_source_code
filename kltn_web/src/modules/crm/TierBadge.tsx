import { formatCurrency } from "@/lib/format";
import type { CustomerTier } from "./tier";

const STYLE: Record<string, { cls: string; icon: string }> = {
  Gold: { cls: "border-[var(--status-reviewing)] bg-[var(--status-reviewing)] text-zinc-950", icon: "🥇" },
  Silver: { cls: "border-[var(--status-inactive)] bg-[var(--status-inactive)] text-white", icon: "🥈" },
  Bronze: { cls: "border-[var(--status-paused)] bg-[var(--status-paused)] text-zinc-950", icon: "🥉" },
};

export function TierBadge({ t }: { t: CustomerTier }) {
  const s = STYLE[t.tier] ?? STYLE.Bronze;
  const detail = `Phí/năm ${formatCurrency(t.inputs.feePerYear)} → ${t.breakdown.fee}đ · ${t.inputs.serviceCount} dịch vụ → ${t.breakdown.service}đ · ${t.inputs.tenureYears} năm → ${t.breakdown.tenure}đ = ${t.score}đ`;
  return (
    <span
      className={`inline-flex min-w-max items-center gap-1.5 whitespace-nowrap rounded-[5px] border-2 border-solid px-3 py-1 text-xs font-semibold ${s.cls}`}
      title={`${detail} (Tier tự tính theo cấu hình)`}
    >
      {s.icon} Hạng {t.tier} · {t.score}đ
    </span>
  );
}

export function TierBreakdown({ t }: { t: CustomerTier }) {
  const rows: [string, string, number][] = [
    ["Phí dịch vụ/năm", formatCurrency(t.inputs.feePerYear), t.breakdown.fee],
    ["Số dịch vụ đang dùng", `${t.inputs.serviceCount}`, t.breakdown.service],
    ["Số năm gắn bó", `${t.inputs.tenureYears} năm`, t.breakdown.tenure],
  ];
  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/10 p-4 text-sm">
      <div className="mb-3 flex items-center gap-2"><TierBadge t={t} /></div>
      <table className="w-full text-xs">
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {rows.map(([k, v, pts]) => (
            <tr key={k}>
              <td className="py-2 text-zinc-500">{k}</td>
              <td className="py-2 text-right font-mono text-zinc-800 dark:text-zinc-200">{v}</td>
              <td className="py-2 w-12 text-right font-semibold text-brand-600 dark:text-brand-400">{pts}đ</td>
            </tr>
          ))}
          <tr className="border-t border-zinc-200 dark:border-zinc-800">
            <td className="py-2 font-bold" colSpan={2}>Tổng điểm</td>
            <td className="py-2 text-right font-bold font-mono">{t.score}đ</td>
          </tr>
        </tbody>
      </table>
      <p className="mt-3 text-[10px] text-zinc-400 leading-normal">Tự tính từ cấu hình bậc điểm hệ thống. Cập nhật tự động khi thay đổi thông tin hoặc hợp đồng.</p>
    </div>
  );
}
