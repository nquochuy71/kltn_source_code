import type {
  BarChartWidget,
  DashboardWidget,
  DashboardFilterDefinition,
  DonutChartWidget,
  CartesianChartWidget,
  MetricWidget,
  TableColumn,
  TableWidget,
} from "./widget-schema";
import type { DashboardFilterValues, FilterControl } from "./table-capabilities";
import type { EmployeePerformanceResult } from "./employee-performance";
import type { DashboardRowTarget } from "./detail-links";

export type WidgetConfig = DashboardWidget;
export type WidgetType = WidgetConfig["type"];
export type MetricWidgetConfig = MetricWidget;
export type BarChartWidgetConfig = BarChartWidget;
export type DonutChartWidgetConfig = DonutChartWidget;
export type CartesianChartWidgetConfig = CartesianChartWidget;
export type ChartWidgetConfig = CartesianChartWidget | DonutChartWidget;
export type TableWidgetConfig = TableWidget;
export type TableColumnConfig = TableColumn;
export type WidgetDisplayConfig = WidgetConfig["displayConfig"];

export type DashboardLayout = {
  columns: number; // default 12
  gap?: number;    // default 4
};

export type DashboardFilter = DashboardFilterDefinition;

export type DashboardConfig = {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  domain: string;
  layout: DashboardLayout;
  widgets: WidgetConfig[];
  filters?: DashboardFilter[] | null;
  isPublished: boolean;
  isFavorite: boolean;
  orderIndex: number;
  createdBy?: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type WidgetDataResult = {
  widgetId: string;
  success: boolean;
  data?: unknown;
  error?: string;
  rowCount?: number;
  pagination?: { page: number; pageSize: number; total: number; totalPages: number };
  filters?: FilterControl[];
  filterValues?: DashboardFilterValues;
  sorting?: { fields: string[]; field?: string; direction: "asc" | "desc" };
  columns?: TableColumnConfig[];
  rowLinks?: Array<string | null>;
  rowTargets?: Array<DashboardRowTarget | null>;
  comparison?: { previous: number | null; difference: number | null; percent: number | null; label: string; favorable: "increase" | "decrease" | "neutral" };
  trend?: Array<{ label: string; value: number | null }>;
  analysisError?: string;
  categoryDetails?: boolean;
  categoryValues?: Record<string, string | boolean>;
  categoryLabels?: Record<string, string>;
};

export type DashboardDataPayload = {
  dashboard: DashboardConfig;
  results: Record<string, WidgetDataResult>;
  employeePerformance?: EmployeePerformanceResult;
};
