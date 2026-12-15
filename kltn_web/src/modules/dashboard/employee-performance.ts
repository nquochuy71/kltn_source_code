import type { DashboardConfig } from "./types";

export function usesEmployeePerformance(dashboard: Pick<DashboardConfig, "slug" | "domain">): boolean {
  return dashboard.domain === "tasks" && dashboard.slug === "thong-ke-tien-do-hieu-suat-nhan-vien";
}

export type EmployeePerformanceCounts = {
  total: number;
  completed: number;
  early: number;
  onTime: number;
  late: number;
  overdue: number;
  unfinished: number;
};

export const EMPTY_PERFORMANCE_COUNTS: EmployeePerformanceCounts = {
  total: 0, completed: 0, early: 0, onTime: 0, late: 0, overdue: 0, unfinished: 0,
};

export type EmployeePerformanceRow = EmployeePerformanceCounts & {
  employeeId: string;
  name: string;
  code: string | null;
};

export type EmployeePerformanceResult = { success: true; rows: EmployeePerformanceRow[] }
  | { success: false; error: string };

export function completionRate(row: EmployeePerformanceCounts): number {
  return row.total ? (row.completed / row.total) * 100 : 0;
}
