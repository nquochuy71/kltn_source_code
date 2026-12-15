"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

type ServiceLineOption = {
  id: string;
  code: string;
  name: string;
  category?: string;
  basePrice: number | bigint | string;
};

const normalize = (text: string) => text.toLocaleLowerCase("vi-VN").normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");

/** The service cell handles both catalog search and a line entered by the user. */
export function ServiceLineInput<T extends ServiceLineOption>({ value, catalog, disabled, focusRequested, rowNumber, className, onChange, onSelect, onUseText }: {
  value: string;
  catalog: T[];
  disabled: boolean;
  focusRequested: boolean;
  rowNumber: number;
  className?: string;
  onChange: (value: string) => void;
  onSelect: (service: T) => boolean;
  onUseText: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const matches = useMemo(() => {
    const query = normalize(value.trim());
    return catalog.filter((service) => !query || normalize(`${service.name} ${service.code} ${service.category}`).includes(query));
  }, [catalog, value]);
  const canUseText = !!value.trim() && !matches.some((service) => normalize(service.name) === normalize(value.trim()));
  const optionCount = matches.length + Number(canUseText);
  const active = Math.min(highlight, Math.max(0, optionCount - 1));

  useEffect(() => {
    if (focusRequested && !disabled) input.current?.focus();
  }, [focusRequested, disabled]);

  useEffect(() => {
    const popup = menu.current;
    const anchor = input.current;
    if (!open || disabled || !popup || !anchor) return;

    // Native popover stays in the sheet's DOM for focus handling and escapes table clipping.
    if (typeof popup.showPopover === "function") popup.showPopover();
    function position() {
      if (!popup || !anchor) return;
      const rect = anchor.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 12;
      const above = rect.top - 12;
      const upward = below < 200 && above > below;
      const maxHeight = Math.max(0, Math.min(300, upward ? above : below));
      const width = Math.min(Math.max(rect.width, 360), window.innerWidth - 24);
      popup.style.width = `${width}px`;
      popup.style.maxHeight = `${maxHeight}px`;
      popup.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))}px`;
      popup.style.top = `${upward ? rect.top - Math.min(popup.scrollHeight, maxHeight) - 4 : rect.bottom + 4}px`;
    }
    function outside(event: MouseEvent) {
      const target = event.target as Node;
      if (!popup?.contains(target) && !anchor?.contains(target)) setOpen(false);
    }
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    document.addEventListener("mousedown", outside);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      document.removeEventListener("mousedown", outside);
      if (typeof popup.hidePopover === "function" && popup.matches(":popover-open")) popup.hidePopover();
    };
  }, [open, disabled, value, catalog]);

  useEffect(() => {
    if (open) menu.current?.querySelector<HTMLElement>(`[data-option-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function choose(index: number) {
    if (disabled) return;
    if (index < matches.length) {
      if (!onSelect(matches[index])) return;
    } else if (canUseText) onUseText();
    setOpen(false);
  }

  return <>
    <input ref={input} type="text" role="combobox" aria-label={`Dịch vụ dòng ${rowNumber}`} aria-autocomplete="list"
      aria-expanded={open && !disabled} aria-controls={open ? listId : undefined}
      aria-activedescendant={open && optionCount ? `${listId}-${active}` : undefined}
      autoComplete="off" disabled={disabled} required={!disabled} value={value}
      placeholder="Chọn dịch vụ hoặc nhập tên..."
      onFocus={() => { setOpen(true); setHighlight(0); }} onBlur={() => setOpen(false)}
      onChange={(event) => { onChange(event.target.value); setOpen(true); setHighlight(0); }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          setOpen(true);
          setHighlight(open ? (active + (event.key === "ArrowDown" ? 1 : -1) + optionCount) % Math.max(1, optionCount) : 0);
        } else if (event.key === "Enter") {
          event.preventDefault();
          if (open && optionCount) choose(active);
          else setOpen(false);
        } else if (event.key === "Escape" && open) {
          event.preventDefault(); event.stopPropagation(); setOpen(false);
        }
      }}
      className={className ?? `min-w-0 flex-1 rounded border border-transparent px-2 py-1 text-sm font-medium text-zinc-900 transition-colors hover:border-zinc-300 focus:border-brand-500 focus:bg-white focus:outline-none disabled:opacity-80 ${disabled ? "disabled:text-inherit" : ""}`} />
    <div ref={menu} id={listId} role="listbox" aria-label="Danh mục dịch vụ" popover="manual" hidden={!open || disabled}
      onMouseDown={(event) => event.preventDefault()}
      className="fixed m-0 overflow-y-auto rounded-lg border border-zinc-200 bg-white p-1 text-sm text-zinc-900 shadow-lg">
      {matches.map((service, index) => <button key={service.id} id={`${listId}-${index}`} type="button" role="option" tabIndex={-1}
        data-option-index={index} aria-selected={active === index} onMouseEnter={() => setHighlight(index)} onClick={() => choose(index)}
        className={`flex w-full items-start justify-between gap-3 rounded px-3 py-2 text-left ${active === index ? "bg-brand-50 text-brand-700" : "hover:bg-zinc-50"}`}>
        <span className="min-w-0"><span className="block font-medium">{service.name}</span>
          <span className="mt-0.5 block text-xs text-zinc-500">{service.code}</span></span>
      <span className="shrink-0 whitespace-nowrap text-xs tabular-nums">{new Intl.NumberFormat("vi-VN").format(typeof service.basePrice === "string" ? Number(service.basePrice) : service.basePrice)} đ</span>
      </button>)}
      {canUseText && <button id={`${listId}-${matches.length}`} type="button" role="option" tabIndex={-1} data-option-index={matches.length}
        aria-selected={active === matches.length} onMouseEnter={() => setHighlight(matches.length)} onClick={() => choose(matches.length)}
        className={`block w-full rounded px-3 py-2 text-left text-brand-700 ${active === matches.length ? "bg-brand-50" : "hover:bg-zinc-50"}`}>
        Sử dụng “{value.trim()}”
      </button>}
      {!optionCount && <p className="px-3 py-2 text-zinc-500">Nhập tên dịch vụ để thêm một dòng.</p>}
    </div>
  </>;
}
