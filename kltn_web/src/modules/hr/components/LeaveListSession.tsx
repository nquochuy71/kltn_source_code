"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { LeaveListCache } from "../leave-list-cache";

const LeaveListContext = createContext<LeaveListCache | null>(null);

export function LeaveListSession({ children }: { children: ReactNode }) {
  const [cache] = useState(() => new LeaveListCache());
  return <LeaveListContext.Provider value={cache}>{children}</LeaveListContext.Provider>;
}

export function useLeaveListCache() {
  const cache = useContext(LeaveListContext);
  if (!cache) throw new Error("Leave list session is missing.");
  return cache;
}
