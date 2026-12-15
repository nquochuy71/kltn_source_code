"use client";

import type { ComponentProps } from "react";
import { useRouter } from "next/navigation";
import { useDashboardQueryCache } from "@/components/shell/DashboardQuerySession";
import { LeadDetailModal } from "./LeadDetailModal";

type Props = Omit<ComponentProps<typeof LeadDetailModal>, "isOpen" | "onClose" | "onSuccess" | "presentation">;

export function LeadDetailPageClient(props: Props) {
  const router = useRouter();
  const cache = useDashboardQueryCache();
  return <LeadDetailModal {...props} presentation="page" isOpen onClose={() => router.push("/sales")}
    onSuccess={() => {
      cache?.markStale("sales");
      router.refresh();
    }} />;
}
