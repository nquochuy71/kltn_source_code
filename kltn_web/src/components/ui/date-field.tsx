"use client";

import * as React from "react";
import { WheelPicker, WheelPickerWrapper } from "@ncdai/react-wheel-picker";
import "@ncdai/react-wheel-picker/style.css";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { getMonthPickerPlacement } from "./month-picker-placement";
import { isoToVn, vnToIso, maskVn, luoiThang, THU_VN, homNayIso } from "@/lib/date-vn";

// ─── DateField Component ─────────────────────────────────────────────────────
//
// Ô NHẬP NGÀY — LUÔN dd/mm/yyyy, trên MỌI máy, không phụ thuộc locale trình duyệt.
//
// VÌ SAO KHÔNG DÙNG <input type="date">:
// - Định dạng hiển thị phụ thuộc locale HỆ ĐIỀU HÀNH, code không đè được.
//   (máy tiếng Anh → mm/dd/yyyy; máy tiếng Việt → dd/mm/yyyy — cùng 1 trang, 2 người thấy khác nhau).
// - Không dùng showPicker() — ném SecurityError trong iframe khác origin.
//
// HỢP ĐỒNG DỮ LIỆU: value/onChange/name đều dùng **chuỗi ISO (yyyy-mm-dd)** — y hệt <input type="date">.
// dd/mm/yyyy chỉ là lớp HIỂN THỊ trong ô nhập; ISO là dạng lưu/gửi server.

export type DateFieldProps = {
  strictInput?: boolean;
  invalid?: boolean;
  describedBy?: string;
  value?: string;          // ISO — controlled
  defaultValue?: string;   // ISO — uncontrolled
  onChange?: (iso: string) => void;
  name?: string;           // → hidden input giữ ISO cho FormData
  id?: string;
  disabled?: boolean;
  required?: boolean;
  min?: string;            // ISO
  max?: string;            // ISO
  className?: string;
  placeholder?: string;
  align?: "left" | "right";
};

export type MonthFieldProps = {
  invalid?: boolean;
  describedBy?: string;
  value?: string; // ISO month: yyyy-mm
  defaultValue?: string; // ISO month: yyyy-mm
  name?: string;
  required?: boolean;
  onChange?: (isoMonth: string) => void;
  id?: string;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  align?: "left" | "right";
};

export function formatMonthPeriod(value: string | null | undefined): string {
  const parts = parseMonthPeriod(value);
  return parts ? `${String(parts.month).padStart(2, "0")}/${parts.year}` : "";
}

type MonthSelection = { year: number; month: number };

function parseMonthPeriod(value: string | null | undefined): MonthSelection | null {
  const match = /^(\d{4})-(\d{2})$/.exec(value ?? "");
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return year >= 1000 && month >= 1 && month <= 12 ? { year, month } : null;
}

function monthSelection(value: string): MonthSelection {
  return parseMonthPeriod(value) ?? parseMonthPeriod(homNayIso().slice(0, 7))!;
}

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, index) => ({
  value: index + 1,
  label: String(index + 1).padStart(2, "0"),
}));

const MONTH_WHEEL_CLASSES = {
  optionItem: "text-zinc-500 tabular-nums dark:text-zinc-400",
  highlightWrapper: "border-y border-zinc-200 bg-white text-brand-700 data-[rwp-focused]:border-brand-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-brand-400",
  highlightItem: "text-base font-semibold tabular-nums",
};

export function MonthYearPicker({
  selection,
  onChange,
  onSelect,
  onClear,
}: {
  selection: MonthSelection;
  onChange: (selection: MonthSelection) => void;
  onSelect: (isoMonth: string) => void;
  onClear?: () => void;
}) {
  const [originYear] = React.useState(() => selection.year);
  const firstYear = Math.max(1000, originYear - 100);
  const lastYear = Math.min(9999, originYear + 100);
  const years = React.useMemo(
    () => Array.from({ length: lastYear - firstYear + 1 }, (_, index) => ({
      value: firstYear + index,
      label: String(firstYear + index),
    })),
    [firstYear, lastYear],
  );
  const monthLabelId = React.useId();
  const yearLabelId = React.useId();

  return (
    <>
      <div className="grid grid-cols-2 text-center text-xs font-medium text-zinc-500 dark:text-zinc-400">
        <p id={monthLabelId}>Tháng</p>
        <p id={yearLabelId}>Năm</p>
      </div>
      <WheelPickerWrapper className="mt-1 rounded-lg bg-white dark:bg-zinc-950">
        <div role="group" aria-labelledby={monthLabelId} className="min-w-0 flex-1">
          <WheelPicker
            options={MONTH_OPTIONS}
            value={selection.month}
            onValueChange={(month) => onChange({ ...selection, month })}
            infinite={false}
            optionItemHeight={36}
            visibleCount={20}
            classNames={MONTH_WHEEL_CLASSES}
          />
        </div>
        <div role="group" aria-labelledby={yearLabelId} className="min-w-0 flex-1">
          <WheelPicker
            options={years}
            value={selection.year}
            onValueChange={(year) => onChange({ ...selection, year })}
            infinite={false}
            optionItemHeight={36}
            visibleCount={20}
            classNames={MONTH_WHEEL_CLASSES}
          />
        </div>
      </WheelPickerWrapper>
      <div className="mt-1 flex items-center justify-between gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
        {onClear ? (
          <button type="button" onClick={onClear} className="text-xs font-medium text-zinc-500 hover:text-brand-700 focus-visible:outline-brand-500 dark:text-zinc-400 dark:hover:text-brand-300">
            Tất cả kỳ
          </button>
        ) : <span />}
        <button
          type="button"
          onClick={() => onSelect(`${selection.year}-${String(selection.month).padStart(2, "0")}`)}
          className="rounded-lg bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700 focus-visible:outline-brand-500"
        >
          Chọn
        </button>
      </div>
    </>
  );
}

export function MonthField({
  invalid,
  describedBy,
  value,
  defaultValue = "",
  name,
  required,
  onChange,
  id,
  disabled,
  className,
  placeholder = "MM/yyyy",
  align = "left",
}: MonthFieldProps) {
  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = React.useState(defaultValue);
  const currentValue = isControlled ? (value || "") : internalValue;

  const wrapRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const pickerId = React.useId();
  const [open, setOpen] = React.useState(false);
  const [selection, setSelection] = React.useState(() => monthSelection(currentValue));
  const [placement, setPlacement] = React.useState({ left: 0, width: 264 });

  const updatePlacement = React.useCallback(() => {
    const anchor = wrapRef.current;
    if (!anchor) return;
    const bounds = { left: 0, right: document.documentElement.clientWidth };
    for (let parent = anchor.parentElement; parent; parent = parent.parentElement) {
      if (!/^(auto|scroll|hidden|clip)$/.test(window.getComputedStyle(parent).overflowX)) continue;
      const rect = parent.getBoundingClientRect();
      bounds.left = Math.max(bounds.left, rect.left + parent.clientLeft);
      bounds.right = Math.min(bounds.right, rect.left + parent.clientLeft + parent.clientWidth);
    }
    const next = getMonthPickerPlacement(anchor.getBoundingClientRect(), bounds, align);
    setPlacement((current) => current.left === next.left && current.width === next.width ? current : next);
  }, [align]);

  React.useEffect(() => {
    if (!open) return;
    function handleOutsideClick(event: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    window.addEventListener("resize", updatePlacement);
    document.addEventListener("scroll", updatePlacement, true);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      window.removeEventListener("resize", updatePlacement);
      document.removeEventListener("scroll", updatePlacement, true);
    };
  }, [open, updatePlacement]);

  function togglePicker() {
    if (disabled) return;
    setSelection(monthSelection(currentValue));
    if (!open) updatePlacement();
    setOpen((current) => !current);
  }

  function handleSelect(isoMonth: string) {
    if (disabled) return;
    if (!isControlled) {
      setInternalValue(isoMonth);
    }
    onChange?.(isoMonth);
    setOpen(false);
    triggerRef.current?.focus();
  }

  return (
    <div
      ref={wrapRef}
      className={cn("relative w-[140px]", className)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          triggerRef.current?.focus();
        }
      }}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      {name && (
        <input
          type="hidden"
          name={name}
          value={currentValue}
          required={required}
        />
      )}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label="Chọn kỳ tháng (MM/yyyy)"
        role="combobox"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? pickerId : undefined}
        onClick={togglePicker}
        className={cn(
          "flex h-9 w-full items-center justify-between rounded-lg border px-3 text-xs transition-colors",
          "border-zinc-300 bg-white text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100",
          "hover:border-zinc-400 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500/30",
          "disabled:cursor-not-allowed disabled:opacity-50",
          invalid && "!border-red-500 focus:!border-red-500 focus:!ring-red-500",
        )}
      >
        <span className={currentValue ? "font-semibold text-zinc-900 dark:text-zinc-100" : "text-zinc-400"}>
          {formatMonthPeriod(currentValue) || placeholder}
        </span>
        <CalendarDays className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
      </button>

      {open && !disabled && (
        <div
          id={pickerId}
          role="dialog"
          aria-label="Chọn tháng và năm"
          style={placement}
          className="absolute top-full z-50 mt-2 rounded-xl border border-zinc-200 bg-white p-4 shadow-xl shadow-black/10 dark:border-zinc-800 dark:bg-zinc-950 dark:shadow-black/40"
        >
          <MonthYearPicker
            selection={selection}
            onChange={setSelection}
            onSelect={handleSelect}
            onClear={required ? undefined : () => handleSelect("")}
          />
        </div>
      )}
    </div>
  );
}

export function DateField({
  strictInput = false,
  invalid,
  describedBy,
  value,
  defaultValue,
  onChange,
  name,
  id,
  disabled,
  required,
  min,
  max,
  className,
  placeholder = "dd/mm/yyyy",
  align = "left",
}: DateFieldProps) {
  const controlled = value !== undefined;
  const [iso, setIso] = React.useState(defaultValue ?? "");
  const isoHienTai = controlled ? (value ?? "") : iso;

  // Chữ trong ô: người đang gõ → giữ nguyên họ gõ; không thì bám theo ISO.
  const [text, setText] = React.useState(() => isoToVn(isoHienTai));
  const dangGo = React.useRef(false);
  React.useEffect(() => {
    if (!dangGo.current) setText(isoToVn(isoHienTai));
  }, [isoHienTai]);

  const [calOpen, setCalOpen] = React.useState(false);
  const wrapRef = React.useRef<HTMLDivElement>(null);

  // Đóng lịch khi click ra ngoài
  React.useEffect(() => {
    if (!calOpen) return;
    function handler(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setCalOpen(false);
      }
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [calOpen]);

  const datIso = React.useCallback(
    (next: string) => {
      if (!controlled) setIso(next);
      onChange?.(next);
    },
    [controlled, onChange]
  );

  function khiGo(raw: string) {
    dangGo.current = true;
    const t = maskVn(raw);
    setText(t);
    const next = vnToIso(t);
    if (next) datIso(next);
    else if (t === "" || strictInput) datIso("");
  }

  function khiRoiO() {
    dangGo.current = false;
    if (strictInput && text && !vnToIso(text)) return;
    // Gõ dở/không hợp lệ → trả về giá trị đang lưu, không để chữ rác nằm lại
    setText(isoToVn(isoHienTai));
  }

  return (
    <div ref={wrapRef} className={cn("relative", className)}>
      <input
        type="text"
        inputMode="numeric"
        id={id}
        value={text}
        onChange={(e) => khiGo(e.target.value)}
        onBlur={khiRoiO}
        disabled={disabled}
        required={required}
        placeholder={placeholder}
        autoComplete="off"
        aria-label="Ngày (dd/mm/yyyy)"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={cn(
          "flex h-9 w-full rounded-lg border px-3 py-2 pr-9 text-sm transition-colors",
          "bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-500",
          "focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500/30",
          "hover:border-zinc-300 dark:hover:border-zinc-700",
          "disabled:cursor-not-allowed disabled:opacity-50",
          invalid && "!border-red-500 focus:!border-red-500 focus:!ring-red-500"
        )}
      />

      {/* ISO cho FormData — server action đọc y như <input type="date"> */}
      {name && <input type="hidden" name={name} value={isoHienTai} />}

      {/* Nút mở lịch */}
      <button
        type="button"
        disabled={disabled}
        aria-label="Mở lịch chọn ngày"
        onClick={() => setCalOpen((v) => !v)}
        className="absolute right-0 top-0 flex h-9 w-9 items-center justify-center rounded-r-lg text-slate-400 transition-colors hover:text-brand-500 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
      >
        <CalendarDays className="h-4 w-4" />
      </button>

      {/* Lịch chọn ngày — dropdown tự vẽ, không phụ thuộc locale */}
      {calOpen && (
        <div
          className={cn(
            "absolute top-full z-50 mt-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3 shadow-2xl shadow-black/10 dark:shadow-black/40",
            align === "right" ? "right-0" : "left-0"
          )}
        >
          <VnCalendar
            key={isoHienTai}
            iso={isoHienTai}
            min={min}
            max={max}
            onChon={(next) => {
              dangGo.current = false;
              datIso(next);
              setText(isoToVn(next));
              setCalOpen(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

// ─── Lịch tiếng Việt, tuần bắt đầu THỨ 2 ────────────────────────────────────
// Tự vẽ để không phụ thuộc locale máy — tên tháng/thứ cứng bằng tiếng Việt.
function VnCalendar({
  iso,
  min,
  max,
  onChon,
}: {
  iso: string;
  min?: string;
  max?: string;
  onChon: (iso: string) => void;
}) {
  const goc = iso || homNayIso();
  const [y, m] = React.useMemo(() => {
    const p = /^(\d{4})-(\d{2})/.exec(goc);
    return p ? [+p[1], +p[2] - 1] : [new Date().getFullYear(), new Date().getMonth()];
  }, [goc]);
  const [nam, setNam] = React.useState(y);
  const [thang, setThang] = React.useState(m);

  const cells = React.useMemo(() => luoiThang(nam, thang), [nam, thang]);
  const homNay = homNayIso();
  const isoCua = (d: number) =>
    `${nam}-${String(thang + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const bChan = (s: string) => (min && s < min) || (max && s > max);

  const namOptions = React.useMemo(() => {
    const current = new Date().getFullYear();
    const list: number[] = [];
    for (let yr = current + 5; yr >= 1970; yr--) {
      list.push(yr);
    }
    return list;
  }, []);

  function doiThang(delta: number) {
    const t = thang + delta;
    if (t < 0) { setThang(11); setNam(nam - 1); }
    else if (t > 11) { setThang(0); setNam(nam + 1); }
    else setThang(t);
  }

  return (
    <div className="w-[250px]">
      {/* Header tháng/năm với dropdown chọn nhanh */}
      <div className="mb-2 flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={() => doiThang(-1)}
          aria-label="Tháng trước"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-950 dark:hover:text-white cursor-pointer"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-1">
          <select
            value={thang}
            onChange={(e) => setThang(Number(e.target.value))}
            className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-1 py-0.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none cursor-pointer"
          >
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i}>
                Thg {i + 1}
              </option>
            ))}
          </select>

          <select
            value={nam}
            onChange={(e) => setNam(Number(e.target.value))}
            className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-1 py-0.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none cursor-pointer max-w-[76px]"
          >
            {namOptions.map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => doiThang(1)}
          aria-label="Tháng sau"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-950 dark:hover:text-white cursor-pointer"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {/* Header thứ trong tuần */}
      <div className="grid grid-cols-7 text-center text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
        {THU_VN.map((t) => (
          <div key={t} className="py-1">
            {t}
          </div>
        ))}
      </div>

      {/* Lưới ngày */}
      <div className="grid grid-cols-7 gap-0.5">
        {cells.map((d, i) => {
          if (d == null) return <div key={`x${i}`} />;
          const s = isoCua(d);
          const daChon = s === iso;
          const chan = !!bChan(s);
          const laHomNay = s === homNay;
          return (
            <button
              key={s}
              type="button"
              disabled={chan}
              onClick={() => onChon(s)}
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-md text-sm transition-colors",
                daChon && "bg-brand-500 font-semibold text-white",
                !daChon && laHomNay && "font-semibold text-brand-500 ring-1 ring-brand-500/40",
                !daChon && !chan && "text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800",
                chan && "cursor-not-allowed opacity-30 text-zinc-300 dark:text-zinc-700"
              )}
            >
              {d}
            </button>
          );
        })}
      </div>

      {/* Footer: Hôm nay + Xoá */}
      <div className="mt-2 flex justify-between border-t border-zinc-100 dark:border-zinc-800 pt-2">
        <button
          type="button"
          onClick={() => onChon(homNay)}
          className="text-xs font-medium text-brand-500 hover:underline"
        >
          Hôm nay
        </button>
        <button
          type="button"
          onClick={() => onChon("")}
          className="text-xs text-zinc-500 dark:text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:underline"
        >
          Xoá
        </button>
      </div>
    </div>
  );
}
