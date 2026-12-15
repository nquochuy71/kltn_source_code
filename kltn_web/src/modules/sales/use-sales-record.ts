"use client";

import { useState } from "react";
import { useDashboardQuery } from "@/components/shell/DashboardQuerySession";

export function useSalesRecord<T>(scope: "customers" | "contracts", id: string, version: string, fetchRecord: () => Promise<T>) {
  const result = useDashboardQuery(scope, `detail:${id}`, fetchRecord, false, version);
  const [visible, setVisible] = useState({ id, data: result.data });

  // Keep the editor mounted when a save reloads this record. A different
  // record or a failed access check clears the previous snapshot.
  if (visible.id !== id || (result.data !== undefined && visible.data !== result.data) || (result.error && visible.data !== undefined)) {
    setVisible({ id, data: result.data });
  }

  return { ...result, data: result.data ?? (visible.id === id && !result.error ? visible.data : undefined) };
}
