"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ContractEditorProvider } from "./ContractEditorState";

export function ContractDetailLayout({ header, children }: { header: ReactNode; children: ReactNode }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const headerElement = headerRef.current;
    if (!container || !headerElement) return;
    const scrollContainer = container.closest("main");

    const syncStickyOffsets = () => {
      // Compensate for the scroll container's padding so no content peeks above the header.
      const topPadding = scrollContainer ? parseFloat(getComputedStyle(scrollContainer).paddingTop) || 0 : 0;
      container.style.setProperty("--contract-sticky-top", `${-topPadding}px`);
      container.style.setProperty("--contract-header-height", `${headerElement.getBoundingClientRect().height}px`);
    };
    syncStickyOffsets();
    const observer = new ResizeObserver(syncStickyOffsets);
    observer.observe(headerElement);
    if (scrollContainer) observer.observe(scrollContainer);
    return () => observer.disconnect();
  }, []);

  return (
    <ContractEditorProvider><div ref={containerRef} className="mx-auto w-full max-w-[1750px] space-y-5 pb-16 [--contract-header-height:0px] [--contract-sticky-top:0px]">
      <div ref={headerRef} className="sticky top-[var(--contract-sticky-top)] z-30 bg-brand-50">
        <section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-xs sm:p-5">
          {header}
        </section>
      </div>
      {children}
    </div></ContractEditorProvider>
  );
}
