"use client";

import { useState, useMemo } from "react";
import { Clock } from "lucide-react";

interface PeriodPickerProps {
  name?: string;
  taxPeriod?: string;
  defaultValue?: string | null;
  disabled?: boolean;
}

type PeriodMode = "THANG" | "QUY" | "NAM";

export function PeriodPicker({
  name = "firstTaxPeriod",
  taxPeriod = "QUY",
  defaultValue,
  disabled = false,
}: PeriodPickerProps) {
  const currentYear = new Date().getFullYear();
  // Dải năm: Lùi 10 năm về trước và tiến 5 năm tới
  const baseYears = useMemo(
    () => Array.from({ length: 16 }, (_, i) => currentYear - 10 + i),
    [currentYear]
  );

  const resolveMode = (tp?: string): PeriodMode => {
    if (tp === "THANG") return "THANG";
    if (tp === "NAM") return "NAM";
    return "QUY";
  };

  const mode = resolveMode(taxPeriod);

  const parseInitial = () => {
    if (!defaultValue || defaultValue.trim() === "") {
      return {
        month: "01",
        quarter: "Q1",
        year: String(currentYear),
      };
    }

    const trimmed = defaultValue.trim();
    const parts = trimmed.split("/");

    if (parts.length === 2) {
      const sub = parts[0];
      const yr = parts[1];
      if (sub.startsWith("Q")) {
        return { month: "01", quarter: sub, year: yr };
      }
      return { month: sub.padStart(2, "0"), quarter: "Q1", year: yr };
    }

    if (trimmed.length === 4) {
      return { month: "01", quarter: "Q1", year: trimmed };
    }

    return {
      month: "01",
      quarter: "Q1",
      year: String(currentYear),
    };
  };

  const initial = parseInitial();
  const [selectedMonth, setSelectedMonth] = useState(initial.month);
  const [selectedQuarter, setSelectedQuarter] = useState(initial.quarter);
  const [selectedYear, setSelectedYear] = useState(initial.year);

  const years = useMemo(() => {
    if (selectedYear && !baseYears.includes(Number(selectedYear))) {
      return [...baseYears, Number(selectedYear)].sort((a, b) => a - b);
    }
    return baseYears;
  }, [baseYears, selectedYear]);

  const formattedValue =
    mode === "NAM"
      ? selectedYear
      : mode === "QUY"
      ? `${selectedQuarter}/${selectedYear}`
      : `${selectedMonth}/${selectedYear}`;

  if (taxPeriod === "KHONG_AP_DUNG" || disabled) {
    return (
      <div className="w-full">
        <input type="hidden" name={name} value="" />
        <div className="w-full rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/20 px-3 py-2 text-xs text-zinc-400 italic">
          Không áp dụng cho dịch vụ sự vụ
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5 w-full min-w-0">
      <input type="hidden" name={name} value={formattedValue} />

      {/* Selectors Grid: Always cleanly divided, with min-w-0 to prevent flex/grid overflow */}
      {mode === "NAM" ? (
        <div className="w-full min-w-0">
          <select
            disabled={disabled}
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none disabled:opacity-60"
          >
            {years.map((y) => (
              <option key={y} value={String(y)}>
                Năm tài chính {y}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 w-full min-w-0">
          {mode === "QUY" ? (
            <div className="min-w-0">
              <select
                disabled={disabled}
                value={selectedQuarter}
                onChange={(e) => setSelectedQuarter(e.target.value)}
                className="w-full min-w-0 truncate rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none disabled:opacity-60"
              >
                <option value="Q1">Quý 1 (T1-T3)</option>
                <option value="Q2">Quý 2 (T4-T6)</option>
                <option value="Q3">Quý 3 (T7-T9)</option>
                <option value="Q4">Quý 4 (T10-T12)</option>
              </select>
            </div>
          ) : (
            <div className="min-w-0">
              <select
                disabled={disabled}
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="w-full min-w-0 truncate rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none disabled:opacity-60"
              >
                {Array.from({ length: 12 }, (_, i) => {
                  const m = String(i + 1).padStart(2, "0");
                  return (
                    <option key={m} value={m}>
                      Tháng {m}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          <div className="min-w-0">
            <select
              disabled={disabled}
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="w-full min-w-0 truncate rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none disabled:opacity-60"
            >
              {years.map((y) => (
                <option key={y} value={String(y)}>
                  Năm {y}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Result Indicator Badge */}
      <div className="flex items-center justify-between text-[11px] text-zinc-500 pl-0.5">
        <span className="flex items-center gap-1 text-zinc-500 dark:text-zinc-400 truncate">
          <Clock className="h-3 w-3 text-zinc-400 shrink-0" />
          <span>Kỳ áp dụng:</span>
        </span>
        <span className="inline-flex items-center px-2 py-0.5 rounded-md font-semibold text-xs bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800/50 font-mono shrink-0 ml-1">
          {formattedValue}
        </span>
      </div>
    </div>
  );
}
