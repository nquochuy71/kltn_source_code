"use client";

import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { TablePagination } from "@/components/ui/table-pagination";

export function Pagination({ page, total, size, pageSizeKey = "size" }: {
  page: number;
  total: number;
  size: number;
  pageSizeKey?: string;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const navigate = (patch: Record<string, number>) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) params.set(key, String(value));
    startTransition(() => router.push(`${pathname}?${params.toString()}`, { scroll: false }));
  };

  return <TablePagination page={page} total={total} pageSize={size} disabled={pending}
    onPageChange={nextPage => navigate({ page: nextPage })}
    onPageSizeChange={nextSize => navigate({ [pageSizeKey]: nextSize, page: 1 })} />;
}
