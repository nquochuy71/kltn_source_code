"use client";

import { useLayoutEffect, useRef } from "react";

export const digitsOnly = (s: string): string => s.replace(/\D/g, "");

const nf = new Intl.NumberFormat("vi-VN");
export const formatVnd = (digits: string): string => (digits ? nf.format(Number(digits)) : "");

export function caretPosAfterDigits(formatted: string, n: number): number {
  if (n <= 0) return 0;
  let count = 0, i = 0;
  for (; i < formatted.length; i++) {
    if (formatted.charCodeAt(i) >= 48 && formatted.charCodeAt(i) <= 57) {
      count++;
      if (count === n) return i + 1;
    }
  }
  return formatted.length;
}

export function MoneyInput({
  value,
  onChange,
  placeholder,
  className,
  inputMode = "numeric",
  id,
  disabled,
  required,
}: {
  value: string;
  onChange: (digits: string) => void;
  placeholder?: string;
  className?: string;
  inputMode?: "numeric" | "decimal";
  id?: string;
  disabled?: boolean;
  required?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const wantCaret = useRef<number | null>(null);
  const display = formatVnd(value);

  useLayoutEffect(() => {
    if (wantCaret.current == null || !ref.current) return;
    const n = wantCaret.current;
    wantCaret.current = null;
    const pos = caretPosAfterDigits(ref.current.value, n);
    ref.current.setSelectionRange(pos, pos);
  });

  return (
    <input
      ref={ref}
      id={id}
      disabled={disabled}
      required={required}
      inputMode={inputMode}
      value={display}
      placeholder={placeholder}
      onChange={(e) => {
        const el = e.currentTarget;
        const caret = el.selectionStart ?? el.value.length;
        wantCaret.current = digitsOnly(el.value.slice(0, caret)).length;
        onChange(digitsOnly(el.value));
      }}
      className={className}
    />
  );
}
