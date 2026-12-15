"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Cloud, HardDrive, Loader2 } from "lucide-react";
import {
  AI_PROVIDER_OPTIONS_UPDATED_EVENT,
  listAiChatProviders,
} from "../chat-client";
import type { AiChatProviderOption, AiProviderName } from "../provider-catalog";

const STORAGE_KEY = "kltn.ai.selected-provider";
const CHANGE_EVENT = "kltn-ai-provider-change";

export function useAiProviderSelection(scope?: "work-priority") {
  const suffix = scope ? `.${scope}` : "";
  const storageKey = STORAGE_KEY + suffix;
  const changeEvent = CHANGE_EVENT + suffix;
  const [providers, setProviders] = useState<AiChatProviderOption[]>([]);
  const [selectedProvider, setSelectedProviderState] = useState<AiProviderName | null>(() => {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(storageKey) as AiProviderName | null;
  });
  const [isLoadingProviders, setIsLoadingProviders] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const loadProviders = () => {
      setIsLoadingProviders(true);
      void listAiChatProviders()
        .then((result) => {
          if (cancelled) return;
          setProviders(result.providers);
          setSelectedProviderState((current) => {
            const next = result.providers.some((item) => item.provider === current)
              ? current
              : result.defaultProvider;
            if (next) window.localStorage.setItem(storageKey, next);
            return next;
          });
        })
        .catch(() => {
          if (!cancelled) setProviders([]);
        })
        .finally(() => {
          if (!cancelled) setIsLoadingProviders(false);
        });
    };
    loadProviders();

    const syncSelection = (event: Event) => {
      const provider = (event as CustomEvent<AiProviderName>).detail;
      setSelectedProviderState(provider);
    };
    window.addEventListener(changeEvent, syncSelection);
    window.addEventListener(AI_PROVIDER_OPTIONS_UPDATED_EVENT, loadProviders);
    return () => {
      cancelled = true;
      window.removeEventListener(changeEvent, syncSelection);
      window.removeEventListener(AI_PROVIDER_OPTIONS_UPDATED_EVENT, loadProviders);
    };
  }, [changeEvent, storageKey]);

  function selectProvider(provider: AiProviderName) {
    if (!providers.some((item) => item.provider === provider)) return;
    window.localStorage.setItem(storageKey, provider);
    setSelectedProviderState(provider);
    window.dispatchEvent(new CustomEvent<AiProviderName>(changeEvent, { detail: provider }));
  }

  return { providers, selectedProvider, selectProvider, isLoadingProviders };
}

type AiProviderSelectorProps = {
  providers: AiChatProviderOption[];
  selectedProvider: AiProviderName | null;
  onSelect: (provider: AiProviderName) => void;
  loading?: boolean;
  disabled?: boolean;
  compact?: boolean;
};

export function AiProviderSelector({
  providers,
  selectedProvider,
  onSelect,
  loading = false,
  disabled = false,
  compact = false,
}: AiProviderSelectorProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const isOpen = open && !disabled && !loading && providers.length > 0;
  const selected = providers.find((item) => item.provider === selectedProvider) ?? providers[0];

  useLayoutEffect(() => {
    if (!isOpen) return;
    const updatePlacement = (event?: Event) => {
      const trigger = triggerRef.current;
      const menu = menuRef.current;
      if (!trigger || !menu) return;
      if (event?.target instanceof Node && menu.contains(event.target)) return;
      const scrollTop = menu.scrollTop;
      const anchor = trigger.getBoundingClientRect();
      const viewport = document.documentElement;
      const margin = 8;
      const gap = 8;
      const width = Math.min(compact ? 288 : 320, viewport.clientWidth - margin * 2);
      menu.style.width = `${Math.max(1, width)}px`;
      menu.style.maxHeight = `${Math.max(0, viewport.clientHeight - margin * 2)}px`;
      const desiredHeight = menu.getBoundingClientRect().height;
      const above = Math.max(0, anchor.top - gap - margin);
      const below = Math.max(0, viewport.clientHeight - anchor.bottom - gap - margin);
      const opensAbove = above >= desiredHeight || above >= below;
      menu.style.maxHeight = `${opensAbove ? above : below}px`;
      const height = menu.getBoundingClientRect().height;
      const preferredLeft = anchor.right - width >= margin ? anchor.right - width : anchor.left;
      const left = Math.max(margin, Math.min(preferredLeft, viewport.clientWidth - margin - width));
      const top = opensAbove ? anchor.top - gap - height : anchor.bottom + gap;
      menu.style.left = `${left}px`;
      menu.style.top = `${Math.max(margin, Math.min(top, viewport.clientHeight - margin - height))}px`;
      menu.style.visibility = "visible";
      menu.scrollTop = scrollTop;
    };
    updatePlacement();
    window.addEventListener("resize", updatePlacement);
    document.addEventListener("scroll", updatePlacement, true);
    const observer = new ResizeObserver(() => updatePlacement());
    if (triggerRef.current) observer.observe(triggerRef.current);
    return () => {
      window.removeEventListener("resize", updatePlacement);
      document.removeEventListener("scroll", updatePlacement, true);
      observer.disconnect();
    };
  }, [isOpen, compact, providers]);

  useEffect(() => {
    if (!isOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node) && !menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeWithEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); triggerRef.current?.focus(); }
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeWithEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeWithEscape);
    };
  }, [isOpen]);

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        disabled={disabled || loading || providers.length === 0}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        title={selected?.recommendation ?? "Chọn model AI"}
        className={`inline-flex items-center justify-between gap-1.5 rounded-lg border border-zinc-300 bg-white text-left text-zinc-700 transition hover:border-brand-400 hover:text-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 ${
          compact ? "h-9 max-w-36 px-2 text-xs" : "h-10 min-w-36 px-3 text-xs"
        }`}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
          ) : selected?.kind === "local" ? (
            <HardDrive className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Cloud className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">{selected?.shortName ?? "Chưa có model"}</span>
        </span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>

      {isOpen && createPortal(
        <div
          ref={menuRef}
          id={menuId}
          role="listbox"
          aria-label="Chọn model AI"
          style={{ position: "fixed", visibility: "hidden" }}
          className="z-50 overflow-y-auto overscroll-contain rounded-lg border border-zinc-200 bg-white p-1.5 shadow-xl dark:border-zinc-800 dark:bg-zinc-950"
        >
          {providers.map((provider) => {
            const active = provider.provider === selected?.provider;
            return (
              <button
                key={provider.provider}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onSelect(provider.provider);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                className={`flex w-full items-start gap-2 rounded-lg px-3 py-2.5 text-left transition focus:outline-none focus:ring-2 focus:ring-brand-500 ${
                  active
                    ? "bg-brand-50 text-brand-800 dark:bg-brand-950/40 dark:text-brand-200"
                    : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-900"
                }`}
              >
                <span className="mt-0.5 rounded-md bg-zinc-100 p-1.5 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">
                  {provider.kind === "local"
                    ? <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
                    : <Cloud className="h-3.5 w-3.5" aria-hidden="true" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-xs font-semibold">
                    {provider.name}
                    <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-[9px] font-medium text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                      {provider.badge}
                    </span>
                  </span>
                  <span className="mt-0.5 block truncate text-[10px] text-zinc-400">{provider.model}</span>
                  <span className="mt-1 block text-[11px] leading-4 text-zinc-500">{provider.recommendation}</span>
                </span>
                {active && <Check className="mt-1 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />}
              </button>
            );
          })}
        </div>, document.body
      )}
    </div>
  );
}
