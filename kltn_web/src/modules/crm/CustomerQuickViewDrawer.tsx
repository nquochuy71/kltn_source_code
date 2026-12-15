"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

export function CustomerQuickViewDrawer({ title, summary, closeHref, children }: {
  title: string;
  summary: string;
  closeHref: string;
  children: ReactNode;
}) {
  const router = useRouter();

  return (
    <Sheet open onOpenChange={(open) => {
      if (!open) router.replace(closeHref, { scroll: false });
    }}>
      <SheetContent side="right" aria-describedby={undefined}
        className="flex flex-col overflow-hidden md:w-[480px]">
        <header className="shrink-0 border-b border-zinc-200 p-5 pr-14">
          <SheetTitle className="break-words text-lg">{title}</SheetTitle>
          <p className="mt-1 text-xs text-zinc-500">{summary}</p>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
