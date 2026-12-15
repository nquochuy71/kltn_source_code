import { z } from "zod";
import { QueryPlanParametersSchema } from "@/modules/ai/query-plan-template";
import { QueryPlanAggregateSchema } from "@/modules/ai/query-readers/shared";
import { TASK_COMPLETION_DESCRIPTION, TASK_COMPLETION_FILTERS } from "@/modules/ai/query-readers/task";
import { TABLE_FILTER_KEYS } from "./table-capabilities";

const WidgetIdSchema = z.string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9_-]+$/)
  .describe("Mã widget duy nhất trong dashboard, chỉ gồm chữ, số, dấu gạch dưới hoặc gạch ngang.");

const GridSpanSchema = z.object({
  cols: z.union([
    z.literal(3),
    z.literal(4),
    z.literal(6),
    z.literal(8),
    z.literal(12),
  ]).describe("Số cột widget chiếm trong lưới 12 cột; chỉ nhận 3, 4, 6, 8 hoặc 12."),
  rows: z.number().int().min(1).max(4).default(1),
}).strict();

const DashboardQueryPlanSchema = z.object({
  resource: z.enum([
    "customer", "task", "contract", "invoice", "payment", "employee",
    "attendance", "leave_request", "remote_work_request",
    "lead", "contact", "customer_onboarding",
    "service_catalog", "customer_service", "contract_service_item",
    "task_checklist", "task_template", "task_revert",
  ]),
  action: z.literal("read"),
  aggregate: QueryPlanAggregateSchema.optional(),
  search: z.string().trim().min(1).max(200).optional(),
  serviceStatus: z.string().optional(),
  customerType: z.string().optional(),
  taskStatus: z.string().optional(),
  taskCompletion: z.union([z.enum(TASK_COMPLETION_FILTERS), z.string().regex(/^\{\{[a-zA-Z][a-zA-Z0-9_]*\}\}$/)])
    .optional().describe(TASK_COMPLETION_DESCRIPTION),
  contractStatus: z.string().optional(),
  contractType: z.string().optional(),
  invoiceStatus: z.string().optional(),
  paymentKind: z.string().optional(),
  period: z.string().optional(),
  departmentId: z.string().optional(),
  active: z.boolean().optional(),
  date: z.string().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  attendanceStatus: z.string().optional(),
  leaveStatus: z.string().optional(),
  leaveType: z.string().optional(),
  leadStatus: z.string().optional(),
  leadSource: z.string().optional(),
  assigneeId: z.string().optional(),
  executorId: z.string().optional(),
  workerId: z.string().optional(),
  workMode: z.string().optional(),
  customerId: z.string().optional(),
  department: z.string().optional(),
  isPrimary: z.boolean().optional(),
  onboardingStatus: z.string().optional(),
  documentStatus: z.string().optional(),
  requiredOnly: z.boolean().optional(),
  summaryOnly: z.boolean().optional(),
  category: z.string().optional(),
  serviceType: z.string().optional(),
  taxPeriodType: z.string().optional(),
  serviceCatalogId: z.string().optional(),
  customerServiceStatus: z.string().optional(),
  billingCycle: z.string().optional(),
  workFrequency: z.string().optional(),
  contractId: z.string().optional(),
  taskId: z.string().optional(),
  done: z.boolean().optional(),
  isRequired: z.boolean().optional(),
  categoryId: z.string().optional(),
  stageId: z.string().optional(),
  groupCode: z.string().optional(),
  isGate: z.boolean().optional(),
  requiresReview: z.boolean().optional(),
  orderBy: z.string().optional(),
  orderDirection: z.enum(["asc", "desc"]).optional(),
  limit: z.number().int().min(1).max(100).optional(),
}).strict().refine((plan) => plan.taskCompletion === undefined || plan.resource === "task", {
  path: ["taskCompletion"], message: "Bộ lọc taskCompletion chỉ áp dụng cho công việc.",
}).describe("QueryPlan chỉ đọc; backend tiếp tục kiểm tra resource, bộ lọc và quyền truy cập.");

const WidgetBaseShape = {
  id: WidgetIdSchema,
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(500).optional(),
  gridSpan: GridSpanSchema,
  queryPlan: DashboardQueryPlanSchema,
  parametersSchema: QueryPlanParametersSchema.optional(),
};

const DetailOptionsShape = {
  drillDown: z.boolean().optional().describe("Bật liên kết xem dữ liệu chi tiết theo đúng truy vấn và quyền hiện tại; false gỡ liên kết."),
};

const DashboardFilterOptionSchema = z.object({
  label: z.string().trim().min(1).max(100),
  value: z.string().trim().min(1).max(100),
}).strict();

export const DashboardFilterSchema = z.object({
  key: z.string().trim().min(1).max(64).regex(/^[a-zA-Z][a-zA-Z0-9_]*$/),
  label: z.string().trim().min(1).max(100),
  type: z.enum(["period", "date", "text", "select", "department", "employee"]),
  default: z.string().trim().max(100).optional(),
  options: z.array(DashboardFilterOptionSchema).max(50).optional(),
}).strict().superRefine((filter, context) => {
  if (filter.type === "select" && !filter.options?.length) {
    context.addIssue({ code: "custom", message: "Bộ lọc lựa chọn cần có danh sách giá trị.", path: ["options"] });
  }
  if (filter.type === "period" && filter.key !== "period") {
    context.addIssue({ code: "custom", message: "Bộ lọc Kỳ phải dùng mã period.", path: ["key"] });
  }
  if (filter.type === "employee") {
    if (filter.key !== "workerId") context.addIssue({ code: "custom", message: "Bộ lọc Nhân viên phải dùng mã workerId.", path: ["key"] });
    if (filter.options?.length) context.addIssue({ code: "custom", message: "Bộ lọc Nhân viên lấy danh sách theo quyền từ hệ thống. Bỏ options khỏi cấu hình.", path: ["options"] });
  }
  if (filter.type === "date" && filter.default && !z.iso.date().safeParse(filter.default).success) {
    context.addIssue({ code: "custom", message: "Ngày mặc định phải có dạng YYYY-MM-DD.", path: ["default"] });
  }
  if (
    filter.default &&
    filter.options?.length &&
    !filter.options.some((option) => option.value === filter.default)
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Giá trị mặc định phải tồn tại trong danh sách lựa chọn của bộ lọc.",
      path: ["default"],
    });
  }
});

export const DashboardFiltersSchema = z.array(DashboardFilterSchema).max(10);

export const MetricWidgetSchema = z.object({
  ...WidgetBaseShape,
  type: z.literal("metric"),
  resultMode: z.literal("total"),
  displayConfig: z.object({
    ...DetailOptionsShape,
    valueField: z.literal("value").default("value"),
    format: z.enum(["currency", "number", "percentage"]).default("number"),
    colorScheme: z.enum(["brand", "emerald", "amber", "indigo", "rose"]).default("brand"),
    comparison: z.union([z.literal(false), z.object({
      mode: z.enum(["previous_period", "previous_year"]),
      favorable: z.enum(["increase", "decrease", "neutral"]).default("neutral"),
    }).strict()]).optional().describe("So sánh với kỳ/ngày trước hoặc cùng kỳ năm trước. QueryPlan phải có period YYYY-MM hoặc date YYYY-MM-DD; không tự điền số mẫu. false gỡ so sánh."),
    trend: z.union([z.literal(false), z.object({ points: z.number().int().min(2).max(12).default(6) }).strict()]).optional()
      .describe("Đường xu hướng từ 2–12 kỳ/ngày thực tế kết thúc ở kỳ hiện chọn. Cần period/date trong QueryPlan. false gỡ xu hướng."),
  }).strict(),
}).strict();

const ChartSeriesSchema = z.object({
  key: z.string().trim().min(1).max(100).refine((key) => !["__proto__", "constructor", "prototype"].includes(key), "Mã chuỗi không hợp lệ.")
    .describe("Tên trường số trong kết quả QueryPlan, ví dụ amount, remainingAmount hoặc paidAmount."),
  name: z.string().trim().min(1).max(100),
  valueField: z.string().trim().min(1).max(100).optional().describe("Trường số từ truy vấn nguồn; mặc định key. Với truy vấn groupBy riêng và key tùy chọn, dùng valueField=value."),
  queryPlan: DashboardQueryPlanSchema.optional().describe("Truy vấn riêng cho chuỗi (ví dụ cùng nhóm period nhưng lọc trạng thái khác nhau). Bỏ qua để dùng queryPlan của widget."),
  parametersSchema: QueryPlanParametersSchema.optional(),
}).strict();

const ChartDisplayConfigSchema = z.object({
  ...DetailOptionsShape,
  categoryField: z.string().trim().min(1).max(100)
    .describe("Tên trường phân loại phẳng, ví dụ status, period, customerName hoặc number."),
  series: z.array(ChartSeriesSchema).min(1).max(6).refine((series) => new Set(series.map((item) => item.key)).size === series.length, "Mã chuỗi biểu đồ không được trùng."),
  categoryOrder: z.enum(["source", "asc", "desc"]).optional(),
}).strict();

export const BarChartWidgetSchema = z.object({
  ...WidgetBaseShape,
  type: z.literal("bar_chart"),
  resultMode: z.literal("rows"),
  displayConfig: ChartDisplayConfigSchema,
}).strict();

export const DonutChartWidgetSchema = z.object({
  ...WidgetBaseShape,
  type: z.literal("donut_chart"),
  resultMode: z.literal("rows"),
  displayConfig: ChartDisplayConfigSchema.extend({ series: z.array(ChartSeriesSchema).length(1) }),
}).strict();

export const LineChartWidgetSchema = z.object({ ...WidgetBaseShape, type: z.literal("line_chart"), resultMode: z.literal("rows"), displayConfig: ChartDisplayConfigSchema }).strict();
export const AreaChartWidgetSchema = z.object({ ...WidgetBaseShape, type: z.literal("area_chart"), resultMode: z.literal("rows"), displayConfig: ChartDisplayConfigSchema }).strict();
export const StackedBarWidgetSchema = z.object({ ...WidgetBaseShape, type: z.literal("stacked_bar"), resultMode: z.literal("rows"), displayConfig: ChartDisplayConfigSchema.extend({ series: z.array(ChartSeriesSchema).min(2).max(6).refine((series) => new Set(series.map((item) => item.key)).size === series.length, "Mã chuỗi biểu đồ không được trùng.") }) }).strict();

export const TableColumnSchema = z.object({
  key: z.string().trim().min(1).max(100)
    .describe("Tên trường phẳng trong kết quả QueryPlan, ví dụ number, customerName, amount hoặc dueDate."),
  header: z.string().trim().min(1).max(100),
  align: z.enum(["left", "center", "right"]).optional(),
  format: z.enum(["currency", "date", "badge", "text", "number"]).optional(),
  hidden: z.boolean().optional().describe("Ẩn cột mặc định; thứ tự phần tử trong columns chính là thứ tự hiển thị."),
}).strict();

export const TableWidgetSchema = z.object({
  ...WidgetBaseShape,
  type: z.literal("table"),
  resultMode: z.literal("rows"),
  displayConfig: z.object({
    drillDown: z.boolean().optional().describe("Tùy chọn tương thích với bảng đã lưu. Liên kết dòng được backend cung cấp tự động."),
    columns: z.array(TableColumnSchema).min(1).max(20),
    columnPicker: z.boolean().optional().describe("Bật chọn ẩn/hiện và đổi thứ tự các cột đã cấu hình. AI cũng có thể sửa key/header/thứ tự/hidden trong columns; chỉ dùng trường backend cho phép."),
    pagination: z.boolean().optional().describe("Bật nút phân trang. Dashboard mới mặc định tắt; false hiển thị toàn bộ kết quả đã lọc, không được cắt ngầm thành trang đầu."),
    sorting: z.boolean().optional().describe("Cho người xem bấm tiêu đề cột để sắp xếp. Chỉ bật khi được yêu cầu."),
    exportExcel: z.boolean().optional().describe("Bật nút xuất Excel của bảng. false gỡ cả nút và khả năng gọi xuất của bảng đó."),
    exportPdf: z.boolean().optional().describe("Bật nút xuất PDF riêng cho bảng, theo bộ lọc và cột đang hiển thị; false gỡ cả nút và quyền gọi xuất PDF của bảng."),
    pageSize: z.number().int().min(1).max(100).optional().describe("Số dòng mỗi trang; mặc định 10. Các dòng còn lại truy cập bằng phân trang, không bị cắt bỏ."),
    filters: z.array(z.enum(TABLE_FILTER_KEYS)).max(8).refine((keys) => new Set(keys).size === keys.length, "Không lặp bộ lọc.").optional()
      .describe("Các bộ lọc cần bật cho bảng; dashboard mới mặc định [], chỉ bật theo yêu cầu. attendance hỗ trợ search, date, departmentId, attendanceStatus. [] gỡ bộ lọc."),
  }).strict(),
}).strict();

export const DashboardWidgetSchema = z.discriminatedUnion("type", [
  MetricWidgetSchema,
  BarChartWidgetSchema,
  DonutChartWidgetSchema,
  LineChartWidgetSchema,
  AreaChartWidgetSchema,
  StackedBarWidgetSchema,
  TableWidgetSchema,
]);

export const DashboardWidgetsSchema = z.array(DashboardWidgetSchema).min(1).max(12);

export type DashboardWidget = z.infer<typeof DashboardWidgetSchema>;
export type DashboardWidgets = z.infer<typeof DashboardWidgetsSchema>;
export type MetricWidget = z.infer<typeof MetricWidgetSchema>;
export type BarChartWidget = z.infer<typeof BarChartWidgetSchema>;
export type DonutChartWidget = z.infer<typeof DonutChartWidgetSchema>;
export type CartesianChartWidget = z.infer<typeof BarChartWidgetSchema> | z.infer<typeof LineChartWidgetSchema> | z.infer<typeof AreaChartWidgetSchema> | z.infer<typeof StackedBarWidgetSchema>;
export type TableWidget = z.infer<typeof TableWidgetSchema>;
export type TableColumn = z.infer<typeof TableColumnSchema>;
export type DashboardFilterDefinition = z.infer<typeof DashboardFilterSchema>;

function toPortableJsonSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toPortableJsonSchema);
  if (!value || typeof value !== "object") return value;

  const source = value as Record<string, unknown>;
  const portable: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(source)) {
    if (key === "$schema") continue;
    if (key === "oneOf") {
      portable.anyOf = toPortableJsonSchema(child);
      continue;
    }
    if (key === "const") {
      portable.enum = [toPortableJsonSchema(child)];
      continue;
    }
    portable[key] = toPortableJsonSchema(child);
  }
  return portable;
}

/** JSON Schema sent to every AI provider; generated from the same Zod contract. */
export function getDashboardWidgetsJsonSchema(): Record<string, unknown> {
  return toPortableJsonSchema(z.toJSONSchema(DashboardWidgetsSchema)) as Record<string, unknown>;
}

export function getDashboardFiltersJsonSchema(): Record<string, unknown> {
  return toPortableJsonSchema(z.toJSONSchema(DashboardFiltersSchema)) as Record<string, unknown>;
}
