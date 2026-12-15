"use client";

import { Fragment, useState, type ReactNode } from "react";
import { Ban, Check, ChevronDown, ShieldCheck, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PermissionDefinition } from "@/lib/permissions-registry";
import { normalizeSearch } from "./matrix-model";

export type MatrixCellState = {
  granted: boolean;
  locked?: boolean;
  source?: "ALLOW" | "DENY" | "INHERIT";
  description: string;
  changed?: boolean;
};
export type MatrixColumn = { id: string; label: string; header: ReactNode };
type Props = {
  columns: MatrixColumn[];
  registry: PermissionDefinition[];
  modules: { code: string; label: string }[];
  cell: (column: string, key: string) => MatrixCellState;
  onToggle: (column: string, key: string) => void;
  onBulk?: (column: string, keys: string[], grant: boolean) => void;
  busy?: boolean;
  children?: ReactNode;
};

export function PermissionMatrix({
  columns,
  registry,
  modules,
  cell,
  onToggle,
  onBulk,
  busy,
  children,
}: Props) {
  const [search, setSearch] = useState("");
  const [moduleCode, setModuleCode] = useState("all");
  const [diff, setDiff] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [active, setActive] = useState<{ row: string; column: string } | null>(
    null,
  );
  const [tooltip, setTooltip] = useState<{
    text: string;
    x: number;
    y: number;
  } | null>(null);
  const query = normalizeSearch(search);
  const hasFilter = query !== "" || moduleCode !== "all";
  const visible = registry.filter(
    (p) =>
      (moduleCode === "all" || p.moduleCode === moduleCode) &&
      normalizeSearch(`${p.label} ${p.key} ${p.description}`).includes(query),
  );
  function show(
    row: string,
    column: string,
    text: string,
    x: number,
    y: number,
  ) {
    setActive({ row, column });
    setTooltip({
      text,
      x: Math.max(8, Math.min(x + 14, window.innerWidth - 328)),
      y: Math.max(8, Math.min(y + 18, window.innerHeight - 128)),
    });
  }
  return (
    <section className="space-y-3" aria-label="Ma trận phân quyền">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-brand-200/70 bg-white p-3">
        <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs font-medium text-zinc-600">
          Tìm quyền
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tên quyền, mã quyền, nghiệp vụ…"
            className="h-10 rounded-lg border border-zinc-200 px-3 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600">
          Phân hệ
          <select
            value={moduleCode}
            onChange={(e) => setModuleCode(e.target.value)}
            className="h-10 max-w-64 rounded-lg border border-zinc-200 bg-white px-3 text-sm"
          >
            <option value="all">Tất cả phân hệ</option>
            {modules.map((m) => (
              <option key={m.code} value={m.code}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 self-end rounded-lg border border-zinc-200 px-3 py-2.5 text-xs">
          <input
            type="checkbox"
            checked={diff}
            onChange={(e) => setDiff(e.target.checked)}
            className="accent-brand-500"
          />
          So sánh chênh lệch
        </label>
        {children}
      </div>
      <p className="text-xs text-zinc-500">
        {visible.length} quyền · {columns.length} cột · Cuộn ngang để xem thêm.
        Rê chuột hoặc dùng Tab để định vị ô.
      </p>
      <div
        tabIndex={0}
        aria-label="Bảng quyền có thể cuộn hai chiều"
        className="[--matrix-label-width:240px] md:[--matrix-label-width:320px] max-h-[65vh] min-h-64 w-full max-w-full isolate overflow-auto overscroll-contain rounded-xl border border-brand-200/80 bg-white [scrollbar-width:thin] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        onMouseLeave={() => {
          setActive(null);
          setTooltip(null);
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) {
            setActive(null);
            setTooltip(null);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setActive(null);
            setTooltip(null);
          }
        }}
      >
        <table
          className="table-fixed border-separate border-spacing-0 text-sm"
          style={{
            width: "100%",
            minWidth: `calc(var(--matrix-label-width) + ${columns.length * 88}px)`,
          }}
        >
          <colgroup>
            <col style={{ width: "var(--matrix-label-width)" }} />
            {columns.map((c) => (
              <col key={c.id} />
            ))}
          </colgroup>
          <thead className="sticky top-0 z-30">
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-40 border-b border-r border-brand-200 bg-brand-50 p-4 text-left align-bottom shadow-sm"
              >
                <span className="text-sm font-semibold text-brand-700">
                  Phân hệ & quyền hạn
                </span>
                <p className="mt-1 text-xs font-normal text-zinc-500">
                  Thay đổi chỉ có hiệu lực sau khi lưu.
                </p>
              </th>
              {columns.map((c) => (
                <th
                  scope="col"
                  key={c.id}
                  className={cn(
                    "break-words border-b border-r border-brand-200 px-1 py-3 text-center align-top text-xs font-medium [overflow-wrap:anywhere]",
                    active?.column === c.id
                      ? "bg-brand-100 text-brand-700"
                      : "bg-brand-50 text-zinc-700",
                  )}
                >
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {modules.map((m) => {
              const rows = visible.filter((p) => p.moduleCode === m.code);
              if (!rows.length) return null;
              const expanded = expandedGroups[m.code] ?? hasFilter;
              return (
                <Fragment key={m.code}>
                  <tr>
                    <th
                      scope="row"
                      className="sticky left-0 z-20 border-b border-r border-brand-200 bg-brand-50 p-3 text-left"
                    >
                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() =>
                          setExpandedGroups((prev) => ({ ...prev, [m.code]: !expanded }))
                        }
                        className="flex w-full items-center gap-2 rounded text-left text-xs font-semibold text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                      >
                        <ChevronDown
                          className={cn(
                            "h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none",
                            !expanded && "-rotate-90",
                          )}
                        />
                        {m.label}
                        <span className="ml-auto shrink-0 text-zinc-500">
                          {rows.length}
                        </span>
                      </button>
                    </th>
                    {columns.map((c) => (
                      <td
                        key={c.id}
                        className={cn(
                          "border-b border-r border-brand-200/60 p-1 text-center",
                          active?.column === c.id
                            ? "bg-brand-100"
                            : "bg-brand-50",
                        )}
                      >
                        {onBulk &&
                          !rows.every((p) => cell(c.id, p.key).locked) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                onBulk(
                                  c.id,
                                  rows.map((p) => p.key),
                                  !rows.every((p) => cell(c.id, p.key).granted),
                                )
                              }
                              title={`Chỉ thay đổi ${rows.length} quyền đang hiển thị của ${m.label} cho ${c.label}`}
                              className="rounded px-1 py-2 text-[10px] font-semibold text-brand-700 hover:bg-brand-100 focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-40"
                            >
                              {rows.every((p) => cell(c.id, p.key).granted)
                                ? "Gỡ tất cả"
                                : "Cấp tất cả"}
                            </button>
                          )}
                      </td>
                    ))}
                  </tr>
                  {expanded &&
                    rows.map((p) => {
                      const same =
                        columns.length > 1 &&
                        columns.every(
                          (c) =>
                            cell(c.id, p.key).granted ===
                              cell(columns[0].id, p.key).granted &&
                            cell(c.id, p.key).source ===
                              cell(columns[0].id, p.key).source,
                        );
                      return (
                        <tr key={p.key} style={{ height: 64 }}>
                          <th
                            scope="row"
                            title={p.description}
                            className={cn(
                              "sticky left-0 z-20 border-b border-r border-zinc-200 px-4 py-2 text-left font-medium shadow-sm",
                              active?.row === p.key
                                ? "bg-brand-100 text-brand-700"
                                : "bg-white text-zinc-800",
                              diff && same && "text-zinc-500",
                            )}
                          >
                            <span className="block text-sm">{p.label}</span>
                            <span className="mt-0.5 block font-mono text-xs font-normal text-zinc-500">
                              {p.key}
                            </span>
                          </th>
                          {columns.map((c) => {
                            const state = cell(c.id, p.key);
                            const text = `${p.label} (${p.key}) · ${c.label} · ${state.description}`;
                            const Icon = state.locked
                              ? ShieldCheck
                              : state.source === "DENY"
                                ? Ban
                                : state.granted
                                  ? Check
                                  : X;
                            const highlight =
                              active?.column === c.id || active?.row === p.key;
                            return (
                              <td
                                key={c.id}
                                className={cn(
                                  "border-b border-r border-zinc-100 p-1 text-center transition-colors motion-reduce:transition-none",
                                  highlight ? "bg-brand-50" : "bg-white",
                                  diff && same && !highlight && "opacity-50",
                                )}
                              >
                                <button
                                  type="button"
                                  disabled={busy}
                                  aria-disabled={state.locked || undefined}
                                  aria-label={text}
                                  aria-pressed={state.granted}
                                  title={text}
                                  onClick={() => onToggle(c.id, p.key)}
                                  onMouseEnter={(e) =>
                                    show(
                                      p.key,
                                      c.id,
                                      text,
                                      e.clientX,
                                      e.clientY,
                                    )
                                  }
                                  onFocus={(e) => {
                                    const rect =
                                      e.currentTarget.getBoundingClientRect();
                                    show(
                                      p.key,
                                      c.id,
                                      text,
                                      rect.right,
                                      rect.bottom,
                                    );
                                  }}
                                  className={cn(
                                    "relative inline-flex h-[48px] w-[48px] items-center justify-center rounded-xl border-2 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:opacity-50",
                                    state.locked
                                      ? "cursor-not-allowed border-amber-400 bg-amber-100 text-amber-800"
                                      : state.source === "DENY"
                                        ? "border-rose-600 bg-rose-500 text-white hover:bg-rose-600"
                                        : state.source === "ALLOW"
                                          ? "border-emerald-600 bg-emerald-500 text-white hover:bg-emerald-600"
                                          : state.source === "INHERIT"
                                            ? state.granted
                                              ? "border-emerald-400 bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                                              : "border-zinc-200 bg-zinc-100 text-zinc-500 hover:border-brand-300"
                                            : state.granted
                                              ? "border-emerald-400 bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                                              : "border-zinc-200 bg-zinc-100 text-zinc-500 hover:border-brand-300 hover:bg-brand-50",
                                    active?.column === c.id &&
                                      active?.row === p.key &&
                                      "ring-2 ring-brand-500 ring-offset-2",
                                    state.changed &&
                                      "outline-2 outline-offset-4 outline-dashed outline-brand-400",
                                  )}
                                >
                                  <Icon
                                    aria-hidden="true"
                                    className="h-[28px] w-[28px]"
                                    strokeWidth={state.granted ? 3 : 2.5}
                                  />
                                  {state.source &&
                                    state.source !== "INHERIT" && (
                                      <span
                                        aria-hidden="true"
                                        className="absolute -right-1 -top-1 rounded bg-white px-1 text-[9px] font-bold text-zinc-700"
                                      >
                                        {state.source === "ALLOW" ? "+" : "−"}
                                      </span>
                                    )}
                                </button>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {(!visible.length || !columns.length) && (
          <p role="status" className="p-10 text-center text-sm text-zinc-500">
            Không có dữ liệu phù hợp. Hãy đổi từ khóa hoặc bộ lọc.
          </p>
        )}
      </div>
      <p className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-zinc-500">
        <span>✓ Đã cấp</span>
        <span>× Chưa cấp</span>
        <span>🛡 CEO cố định</span>
        <span>+ ALLOW cá biệt</span>
        <span>− DENY cá biệt</span>
        <span>Kế thừa nhóm: tick xanh nếu đã cấp</span>
        <span>Viền nét đứt: chưa lưu</span>
      </p>
      {tooltip && (
        <div
          role="tooltip"
          className="pointer-events-none fixed z-[60] w-80 max-w-[calc(100vw-16px)] rounded-lg border border-brand-200 bg-brand-950 px-3 py-2 text-xs leading-relaxed text-white shadow-lg"
          style={{ left: tooltip.x, top: tooltip.y }}
        >
          {tooltip.text}
        </div>
      )}
    </section>
  );
}
