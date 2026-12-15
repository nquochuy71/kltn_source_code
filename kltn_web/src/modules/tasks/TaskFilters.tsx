"use client";

import { useState, useTransition, useRef, useEffect } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { Search, X, ChevronDown, Loader2 } from "lucide-react";
import type { Option } from "./TaskBoard";
import { PERIOD_QUICK } from "@/lib/date-range";
import { cn } from "@/lib/utils";
import {
  getStandardPeriods,
  STANDARD_SERVICE_CATEGORIES,
  DUE_LABEL,
  type CategoryOption,
} from "./filters-util";

/// Chọn-nhiều có ô tìm kiếm bên trong (MultiSelectField theo chuẩn dhco)
function MultiSelectField({
  label,
  placeholder,
  options,
  selected,
  onChange,
  disabled = false,
}: {
  label: string;
  placeholder: string;
  options: Option[];
  selected: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  const ql = query.trim().toLowerCase();
  const filtered = options.filter((o) => {
    if (!ql) return true;
    const nameMatch = o.name.toLowerCase().includes(ql);
    const codeMatch = o.fileCode?.toLowerCase().includes(ql);
    return nameMatch || codeMatch;
  });

  const toggle = (id: string) => {
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  };

  const selectAllFiltered = () => {
    const combined = Array.from(new Set([...selected, ...filtered.map((f) => f.id)]));
    onChange(combined);
  };

  const clearSelected = () => {
    onChange([]);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors",
          selected.length > 0
            ? "border-brand-300 dark:border-brand-800 bg-brand-50/80 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 font-semibold"
            : "border-zinc-200 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-800/50 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800",
          disabled && "cursor-not-allowed opacity-50"
        )}
      >
        <span>
          {label}
          {selected.length > 0 && (
            <span className="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-md bg-brand-500 px-1 text-[10px] font-bold text-white">
              {selected.length}
            </span>
          )}
        </span>
        <ChevronDown className={cn("h-3.5 w-3.5 text-zinc-400 transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="absolute left-0 z-50 mt-1.5 w-72 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-2 ">
          <div className="relative mb-1.5">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              className="h-7 w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 pl-7 pr-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
          </div>

          <div className="mb-1 flex items-center justify-between px-1 text-[11px] text-zinc-500">
            <span>Đã chọn: {selected.length}</span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={selectAllFiltered}
                className="text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
              >
                Chọn hết
              </button>
              {selected.length > 0 && (
                <button
                  type="button"
                  onClick={clearSelected}
                  className="text-zinc-500 hover:text-red-500 hover:underline cursor-pointer"
                >
                  Bỏ chọn
                </button>
              )}
            </div>
          </div>

          <ul className="max-h-52 overflow-y-auto py-0.5 space-y-0.5">
            {filtered.slice(0, 100).map((o) => {
              const isChecked = selected.includes(o.id);
              return (
                <li key={o.id}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggle(o.id)}
                      className="h-3.5 w-3.5 rounded border-zinc-300 text-brand-500 focus:ring-brand-500"
                    />
                    <span className="truncate">
                      {o.fileCode && (
                        <span className="font-semibold text-brand-600 dark:text-brand-400">[{o.fileCode}] </span>
                      )}
                      {o.name}
                    </span>
                  </label>
                </li>
              );
            })}
            {filtered.length === 0 && (
              <li className="px-2 py-3 text-center text-xs text-zinc-400">Không tìm thấy</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

export function TaskFilters({
  staff,
  customers,
  canManage,
  categories,
  periods,
}: {
  staff: Option[];
  customers: Option[];
  canManage: boolean;
  categories?: CategoryOption[];
  periods?: string[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const urlQ = searchParams.get("q") ?? "";
  const [prevUrlQ, setPrevUrlQ] = useState(urlQ);
  const [q, setQ] = useState(urlQ);

  if (prevUrlQ !== urlQ) {
    setPrevUrlQ(urlQ);
    setQ(urlQ);
  }

  const curAssignees = (searchParams.get("assignee") ?? "").split(",").filter(Boolean);
  const curCustomers = (searchParams.get("customer") ?? "").split(",").filter(Boolean);
  const curPeriod = searchParams.get("period") ?? "";
  const curCategory = searchParams.get("category") ?? "";
  const curDue = searchParams.get("due") ?? "";
  const curMine = searchParams.get("mine") === "1";

  const updateParam = (key: string, val: string | null) => {
    const params = new URLSearchParams(searchParams.toString());
    if (val && val !== "ALL") {
      params.set(key, val);
    } else {
      params.delete(key);
    }
    params.delete("page"); // Reset page
    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`);
    });
  };

  // Debounce 300ms: Tự động cập nhật URL params q khi người dùng dừng gõ
  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = q.trim();
      if (trimmed !== urlQ) {
        updateParam("q", trimmed || null);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [q, urlQ]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateMultiParam = (key: string, values: string[]) => {
    const params = new URLSearchParams(searchParams.toString());
    if (values.length > 0) {
      params.set(key, values.join(","));
    } else {
      params.delete(key);
    }
    params.delete("page");
    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`);
    });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = q.trim();
    if (trimmed !== urlQ) {
      updateParam("q", trimmed || null);
    }
  };

  const handleClear = () => {
    setQ("");
    const params = new URLSearchParams();
    const curView = searchParams.get("view");
    if (curView) params.set("view", curView);
    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`);
    });
  };

  const standardPeriods = getStandardPeriods();
  const periodOptions = Array.from(
    new Set([...standardPeriods.map((p) => p.value), ...(periods ?? [])])
  );

  const categoryList = categories && categories.length > 0 ? categories : STANDARD_SERVICE_CATEGORIES;

  // Danh sách chip bộ lọc đang kích hoạt
  const chips: { key: string; label: string; onRemove: () => void }[] = [];
  if (q) {
    chips.push({
      key: "q",
      label: `Tìm: "${q}"`,
      onRemove: () => {
        setQ("");
        updateParam("q", null);
      },
    });
  }
  if (curMine) {
    chips.push({
      key: "mine",
      label: "Việc của tôi",
      onRemove: () => updateParam("mine", null),
    });
  }
  if (curPeriod) {
    const pObj = standardPeriods.find((p) => p.value === curPeriod);
    chips.push({
      key: "period",
      label: pObj ? pObj.label : `Kỳ ${curPeriod}`,
      onRemove: () => updateParam("period", null),
    });
  }
  if (curCategory) {
    const cObj = categoryList.find((c) => c.code === curCategory || c.id === curCategory);
    chips.push({
      key: "category",
      label: `Nhóm: ${cObj?.name ?? curCategory}`,
      onRemove: () => updateParam("category", null),
    });
  }
  if (curDue) {
    chips.push({
      key: "due",
      label: `Hạn: ${DUE_LABEL[curDue] ?? curDue}`,
      onRemove: () => updateParam("due", null),
    });
  }
  for (const asgId of curAssignees) {
    const uName = staff.find((u) => u.id === asgId)?.name ?? asgId;
    chips.push({
      key: `asg-${asgId}`,
      label: `Phụ trách: ${uName}`,
      onRemove: () => updateMultiParam("assignee", curAssignees.filter((id) => id !== asgId)),
    });
  }
  for (const custId of curCustomers) {
    const c = customers.find((x) => x.id === custId);
    const cName = c ? (c.fileCode ? `[${c.fileCode}] ${c.name}` : c.name) : custId;
    chips.push({
      key: `cust-${custId}`,
      label: `KH: ${cName}`,
      onRemove: () => updateMultiParam("customer", curCustomers.filter((id) => id !== custId)),
    });
  }

  return (
    <div className="space-y-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 ">
      {/* Hàng điều khiển bộ lọc */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Search Input */}
        <form onSubmit={handleSearchSubmit} className="relative min-w-[200px] flex-1 sm:max-w-xs">
          {isPending ? (
            <Loader2 className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-brand-500 animate-spin" />
          ) : (
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          )}
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Tìm việc, khách hàng, mã KH…"
            className="h-8 w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-800/50 pl-8 pr-7 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-brand-500"
          />
          {q && (
            <button
              type="button"
              onClick={() => {
                setQ("");
                updateParam("q", null);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </form>

        {/* Filter "Việc của tôi" */}
        <button
          type="button"
          onClick={() => updateParam("mine", curMine ? null : "1")}
          className={cn(
            "h-8 rounded-lg px-3 text-xs font-semibold transition-colors shrink-0",
            curMine
              ? "bg-brand-500 text-white"
              : "border border-zinc-200 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-800/50 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          )}
        >
          Việc của tôi
        </button>

        {/* MultiSelect Phụ trách */}
        {canManage && (
          <MultiSelectField
            label="Phụ trách"
            placeholder="Tìm nhân sự…"
            options={staff}
            selected={curAssignees}
            onChange={(ids) => updateMultiParam("assignee", ids)}
          />
        )}

        {/* MultiSelect Khách hàng */}
        <MultiSelectField
          label="Khách hàng"
          placeholder="Tìm tên / mã KH…"
          options={customers}
          selected={curCustomers}
          onChange={(ids) => updateMultiParam("customer", ids)}
        />

        {/* Dropdown Kỳ kê khai */}
        <div className="relative shrink-0">
          <select
            value={curPeriod}
            onChange={(e) => updateParam("period", e.target.value)}
            className={cn(
              "h-8 rounded-lg border px-2 text-xs focus:outline-none transition-colors",
              curPeriod
                ? "border-brand-300 dark:border-brand-800 bg-brand-50/80 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 font-semibold"
                : "border-zinc-200 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-800/50 text-zinc-700 dark:text-zinc-300"
            )}
          >
            <option value="">Kỳ kê khai: Tất cả</option>
            {standardPeriods.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
            {periodOptions
              .filter((pv) => !standardPeriods.some((sp) => sp.value === pv))
              .map((pv) => (
                <option key={pv} value={pv}>
                  Kỳ {pv}
                </option>
              ))}
          </select>
        </div>

        {/* Dropdown Nhóm dịch vụ (category) */}
        <div className="relative shrink-0">
          <select
            value={curCategory}
            onChange={(e) => updateParam("category", e.target.value)}
            className={cn(
              "h-8 rounded-lg border px-2 text-xs focus:outline-none transition-colors",
              curCategory
                ? "border-brand-300 dark:border-brand-800 bg-brand-50/80 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 font-semibold"
                : "border-zinc-200 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-800/50 text-zinc-700 dark:text-zinc-300"
            )}
          >
            <option value="">Nhóm dịch vụ: Tất cả</option>
            {categoryList.map((c) => (
              <option key={c.code || c.id} value={c.code || c.id}>
                {c.name} ({c.code})
              </option>
            ))}
          </select>
        </div>

        {/* Filter Hạn chót */}
        <div className="relative shrink-0">
          <select
            value={curDue}
            onChange={(e) => updateParam("due", e.target.value)}
            className={cn(
              "h-8 rounded-lg border px-2 text-xs focus:outline-none transition-colors",
              curDue
                ? "border-brand-300 dark:border-brand-800 bg-brand-50/80 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 font-semibold"
                : "border-zinc-200 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-800/50 text-zinc-700 dark:text-zinc-300"
            )}
          >
            <option value="">Hạn chót: Tất cả</option>
            <option value="today">Hôm nay</option>
            <option value="next7">7 ngày tới</option>
            <option value="overdue">Quá hạn</option>
            {PERIOD_QUICK.map((p) => (
              <option key={p.v} value={p.v}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Danh sách Chip bộ lọc đang kích hoạt */}
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-zinc-100 dark:border-zinc-800 text-xs">
          <span className="text-[11px] font-medium text-zinc-400">Đang lọc ({chips.length}):</span>
          {chips.map((c) => (
            <span
              key={c.key}
              className="inline-flex items-center gap-1 rounded-md border border-brand-200 dark:border-brand-800 bg-brand-50/80 dark:bg-brand-950/40 px-2 py-0.5 text-xs text-brand-700 dark:text-brand-300 font-medium"
            >
              {c.label}
              <button
                type="button"
                onClick={c.onRemove}
                className="rounded-xs hover:bg-brand-200 dark:hover:bg-brand-800 p-0.5 text-brand-500 hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-200"
                title="Gỡ bộ lọc"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={handleClear}
            className="ml-auto text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 underline cursor-pointer"
          >
            Xóa tất cả
          </button>
        </div>
      )}
    </div>
  );
}
