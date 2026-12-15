import type { Role } from "@prisma/client";
import {
  canAccessResource,
  type PolicyAction,
  type PolicyResource,
} from "@/lib/access-policy";
import {
  getDashboardFiltersJsonSchema,
  getDashboardWidgetsJsonSchema,
} from "@/modules/dashboard/widget-schema";
import type { AiAccessContext } from "../permissions";
import {
  AI_READ_RESOURCE_NAMES,
  getAiReadRequirements,
  describeAiReadResultFields,
} from "../resource-registry";
import type { AiDomain } from "../schema";
import { describeAggregateCapabilities } from "../query-readers/shared";
import { TASK_COMPLETION_DESCRIPTION, TASK_COMPLETION_FILTERS } from "../query-readers/task";
import { describeDashboardTableFilters } from "@/modules/dashboard/table-capabilities";

const TASK_PERFORMANCE_CHART_GUIDANCE = "Biểu đồ hiệu suất theo nhân viên dùng bar_chart, categoryField=workerId và task aggregate={operation:'groupBy',field:'workerId'}. Hệ thống hiển thị tên nhân viên theo mã. Dùng queryPlan riêng cho mỗi chuỗi tổng việc, hoàn thành, sớm hạn và trễ hạn, với cùng bộ lọc phạm vi, valueField=value và key riêng. Tổng việc bỏ taskCompletion; các chuỗi còn lại lần lượt dùng COMPLETED, EARLY, LATE. Không dùng isLate/isEarly trong QueryPlan.";
const DASHBOARD_EMPLOYEE_FILTER_GUIDANCE = "Với nguồn task, bộ lọc chung Nhân viên dùng {key:'workerId',type:'employee',label:'Nhân viên'}; hệ thống lấy danh sách theo quyền, không truyền options. Mỗi widget task cần lọc (kể cả từng series có queryPlan riêng) gắn queryPlan.workerId='{{workerId}}' và khai báo parametersSchema.properties.workerId={type:'string'}, không đưa workerId vào required. search là tìm nội dung công việc. Khi thêm hoặc gỡ binding, gửi widgets và filters cùng một lần update.";

/**
 * Function Declarations cho LLM Function Calling.
 *
 * File này định nghĩa danh sách tools mà LLM (Gemini/OpenAI) có thể gọi.
 * LLM đọc `description` để tự quyết định tool nào phù hợp với câu hỏi người dùng.
 * Backend chỉ thực thi tool khi LLM yêu cầu.
 */

export type FunctionParameter = {
  [key: string]: unknown;
  type?: string | string[];
  description?: string;
  enum?: unknown[];
  properties?: Record<string, FunctionParameter>;
  required?: string[];
  items?: FunctionParameter;
  anyOf?: FunctionParameter[];
};

export type FunctionDeclaration = {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, FunctionParameter>;
    required?: string[];
  };
};

export const AI_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "query_records",
    description:
      "Tra cứu khách hàng, khách hàng tiềm năng, người liên hệ, hồ sơ tiếp nhận, danh mục dịch vụ, dịch vụ khách hàng, hạng mục hợp đồng, công việc, checklist, quy trình chuẩn, lịch sử trả việc, hợp đồng, hóa đơn, thanh toán, nhân viên, chấm công, nghỉ phép hoặc làm việc từ xa bằng QueryPlan an toàn. " +
      "Backend tự áp dụng cả quyền phân hệ và phạm vi dữ liệu của tài khoản; AI không được truyền hay thay thế điều kiện phạm vi.",
    parameters: {
      type: "object",
      properties: {
        resource: {
          type: "string",
          description: "Loại dữ liệu cần đọc.",
          enum: AI_READ_RESOURCE_NAMES,
        },
        action: {
          type: "string",
          description: "Thao tác dữ liệu an toàn.",
          enum: ["read"],
        },
        aggregate: {
          type: "object",
          description:
            "Phép tổng hợp tùy chọn. Dùng count cho câu hỏi số lượng; sum/average cần field số; groupBy cần field phân nhóm. " +
            `Khả năng theo resource: ${describeAggregateCapabilities()}`,
          properties: {
            operation: {
              type: "string",
              enum: ["count", "sum", "average", "groupBy"],
            },
            field: {
              type: "string",
              description: "Trường cần tính tổng, trung bình hoặc phân nhóm; không truyền với count.",
            },
          },
          required: ["operation"],
        },
        search: {
          type: "string",
          description: "Từ khóa phù hợp với resource, ví dụ tên, mã, tiêu đề hoặc mã số thuế.",
        },
        serviceStatus: {
          type: "string",
          description: "Lọc trạng thái dịch vụ.",
          enum: ["LEAD", "REVIEWING", "ACTIVE", "PAUSED", "CHURNED", "DISSOLVED"],
        },
        customerType: {
          type: "string",
          description: "Lọc loại khách hàng.",
          enum: ["DOANH_NGHIEP", "HO_KINH_DOANH"],
        },
        taskStatus: {
          type: "string",
          description: "Lọc trạng thái công việc.",
          enum: ["TODO", "IN_PROGRESS", "WAITING_DOCS", "REVIEW", "STUCK", "DONE", "SUBMITTED"],
        },
        taskCompletion: {
          type: "string",
          description: TASK_COMPLETION_DESCRIPTION,
          enum: [...TASK_COMPLETION_FILTERS],
        },
        contractStatus: {
          type: "string",
          description: "Lọc trạng thái hợp đồng, ví dụ DRAFT, ACTIVE, EXPIRED hoặc TERMINATED.",
        },
        contractType: {
          type: "string",
          description: "Lọc loại hợp đồng, ví dụ DINH_KY hoặc VU_VIEC.",
        },
        invoiceStatus: {
          type: "string",
          description: "DRAFT/POSTED là trạng thái chứng từ; UNPAID/PARTIAL/PAID tính từ số tiền; OVERDUE là khoản còn nợ đã qua hạn trả.",
          enum: ["DRAFT", "POSTED", "UNPAID", "SENT", "PARTIAL", "PAID", "OVERDUE"],
        },
        paymentKind: {
          type: "string",
          description: "Lọc loại bút toán thanh toán.",
          enum: ["PAYMENT", "PREPAID", "REVERSAL"],
        },
        period: {
          type: "string",
          description: "Lọc kỳ nghiệp vụ, ví dụ 2026-09 hoặc 2026-Q3. Với attendance, dùng YYYY-MM cho cả tháng, không gửi thêm date/dateFrom/dateTo.",
        },
        departmentId: {
          type: "string",
          description: "Lọc nhân viên theo ID phòng ban đã xác thực. Với attendance, nếu người dùng nêu tên hoặc mã phòng, dùng department thay vì tự suy ra ID.",
        },
        employeeReferences: {
          type: "array",
          description:
            "Chỉ dùng cho attendance khi người dùng nêu một hoặc nhiều nhân viên. " +
            "Truyền nguyên văn ID, mã nhân viên, email hoặc tên nhìn thấy trong câu hỏi/lịch sử; không tự viết tắt hay sáng tạo mã.",
          items: { type: "string" },
        },
        active: {
          type: "boolean",
          description: "Lọc trạng thái hoạt động của nhân viên, dịch vụ, dịch vụ khách hàng hoặc đầu việc chuẩn.",
        },
        date: {
          type: "string",
          description: "Ngày nghiệp vụ theo YYYY-MM-DD. Attendance mặc định ngày hiện tại theo Asia/Ho_Chi_Minh khi không có ngày, tháng hoặc khoảng ngày.",
        },
        dateFrom: {
          type: "string",
          description: "Ngày bắt đầu khoảng lọc theo YYYY-MM-DD cho chấm công, đơn HR hoặc lịch sử trả việc. Với attendance phải gửi cả dateTo.",
        },
        dateTo: {
          type: "string",
          description: "Ngày kết thúc khoảng lọc theo YYYY-MM-DD cho chấm công, đơn HR hoặc lịch sử trả việc. Với attendance phải gửi cả dateFrom.",
        },
        attendanceStatus: {
          type: "string",
          description: "Trạng thái chấm công đã được backend tính theo lịch làm việc, đơn được duyệt và log thực tế.",
          enum: [
            "ON_TIME", "LATE", "NEEDS_REVIEW", "REJECTED", "WFH_APPROVED",
            "PAID_LEAVE", "OTHER_LEAVE", "DAY_OFF", "ABSENT", "NOT_CHECKED_IN", "NOT_DUE",
          ],
        },
        leaveStatus: {
          type: "string",
          description: "Trạng thái đơn nghỉ phép hoặc đơn làm việc từ xa.",
          enum: ["PENDING", "APPROVED", "REJECTED"],
        },
        leaveType: {
          type: "string",
          description: "Mã loại nghỉ, ví dụ ANNUAL, SICK, UNPAID, MATERNITY, WFH hoặc OTHER.",
        },
        leadStatus: {
          type: "string",
          description: "Lọc trạng thái khách hàng tiềm năng/cơ hội bán hàng.",
          enum: ["NEW", "QUALIFYING", "QUOTED", "WAITING_SIGN", "WON", "LOST"],
        },
        leadSource: {
          type: "string",
          description: "Lọc nguồn của khách hàng tiềm năng.",
        },
        assigneeId: {
          type: "string",
          description: "Lọc lead hoặc dịch vụ theo ID người phụ trách; không dùng trường này cho nhân viên/chấm công.",
        },
        customerId: {
          type: "string",
          description: "Lọc người liên hệ hoặc hồ sơ tiếp nhận theo ID khách hàng.",
        },
        department: {
          type: "string",
          description: "Lọc người liên hệ theo bộ phận. Với attendance, truyền nguyên văn tên hoặc mã phòng được yêu cầu. Backend kiểm tra tên/mã; không bỏ điều kiện phòng ban khi chưa biết phòng có tồn tại.",
        },
        isPrimary: {
          type: "boolean",
          description: "Chỉ lấy người liên hệ chính hoặc người liên hệ phụ.",
        },
        onboardingStatus: {
          type: "string",
          description: "Lọc trạng thái tiếp nhận khách hàng.",
          enum: ["PENDING", "COLLECTING", "CHECKING", "READY", "ACTIVE", "PAUSED"],
        },
        documentStatus: {
          type: "string",
          description: "Lọc trạng thái tài liệu trong hồ sơ tiếp nhận.",
          enum: ["MISSING", "SUBMITTED", "VERIFIED"],
        },
        requiredOnly: {
          type: "boolean",
          description: "Chỉ xét tài liệu bắt buộc khi đọc hồ sơ tiếp nhận.",
        },
        summaryOnly: {
          type: "boolean",
          description: "Với hồ sơ tiếp nhận, chỉ lấy tên khách hàng, trạng thái và thống kê nhóm để giảm dữ liệu trả về.",
        },
        category: {
          type: "string",
          description: "Lọc danh mục dịch vụ theo nhóm nghiệp vụ.",
        },
        serviceType: {
          type: "string",
          description: "Lọc loại dịch vụ trong danh mục.",
          enum: ["RECURRING", "YEARLY", "ONE_OFF"],
        },
        taxPeriodType: {
          type: "string",
          description: "Lọc dịch vụ theo loại kỳ kê khai thuế.",
          enum: ["MONTHLY", "QUARTERLY", "FLEXIBLE", "YEARLY", "NONE"],
        },
        serviceCatalogId: {
          type: "string",
          description: "Lọc dịch vụ khách hàng hoặc hạng mục hợp đồng theo ID danh mục dịch vụ.",
        },
        customerServiceStatus: {
          type: "string",
          description: "Lọc trạng thái dịch vụ khách hàng.",
          enum: ["PENDING", "ACTIVE", "PAUSED", "ENDED"],
        },
        billingCycle: {
          type: "string",
          description: "Lọc dịch vụ khách hàng theo chu kỳ thanh toán, ví dụ THANG, QUY hoặc VU_VIEC.",
        },
        workFrequency: {
          type: "string",
          description: "Lọc dịch vụ khách hàng theo tần suất thực hiện.",
        },
        contractId: {
          type: "string",
          description: "Lọc hạng mục dịch vụ theo ID hợp đồng.",
        },
        taskId: {
          type: "string",
          description: "Lọc checklist hoặc lịch sử trả việc theo ID công việc.",
        },
        done: {
          type: "boolean",
          description: "Lọc bước checklist theo trạng thái đã hoàn thành.",
        },
        isRequired: {
          type: "boolean",
          description: "Lọc bước checklist bắt buộc hoặc tùy chọn.",
        },
        categoryId: {
          type: "string",
          description: "Lọc đầu việc chuẩn theo ID danh mục công việc.",
        },
        stageId: {
          type: "string",
          description: "Lọc đầu việc chuẩn theo ID giai đoạn.",
        },
        groupCode: {
          type: "string",
          description: "Lọc đầu việc chuẩn theo mã nhóm/bộ phận.",
        },
        isGate: {
          type: "boolean",
          description: "Lọc đầu việc chuẩn có hoặc không phải cửa kiểm soát.",
        },
        requiresReview: {
          type: "boolean",
          description: "Lọc đầu việc chuẩn có hoặc không yêu cầu review.",
        },
        orderBy: {
          type: "string",
          description: "Trường sắp xếp hợp lệ của resource đang truy vấn.",
          enum: [
            "referenceCode", "name", "title", "status", "serviceStatus",
            "contractCode", "number", "amount", "effectiveAt", "expireAt",
            "issueDate", "dueDate", "paidDate", "createdAt", "employeeName",
            "checkInTime", "date", "startDate", "endDate", "daysCount", "workDate",
            "value", "expectedCloseDate", "department", "onboardingStatus",
            "code", "basePrice", "negotiatedPrice", "order",
            "period", "unitPrice",
            "done", "isRequired", "sortOrder", "benchmarkHours", "revertedAt",
          ],
        },
        orderDirection: {
          type: "string",
          description: "Chiều sắp xếp.",
          enum: ["asc", "desc"],
        },
        limit: {
          type: "integer",
          description: "Số bản ghi cần lấy, từ 1 đến 100.",
        },
      },
      required: ["resource", "action"],
    },
  },
  {
    name: "export_report",
    description:
      "Tạo tệp Excel, PDF hoặc Word trong cuộc hội thoại. source=data xuất bảng ERP đã kiểm chứng, không nhận dòng dữ liệu tự đặt. " +
      "source=conversation xuất câu trả lời được chỉ định; source=draft soạn văn bản theo yêu cầu và truyền toàn bộ văn bản trong content. Backend kiểm tra quyền trước khi tạo tệp.",
    parameters: {
      type: "object",
      properties: {
        format: {
          type: "string",
          description: "Định dạng người dùng yêu cầu: xlsx cho Excel, pdf, docx cho Word.",
          enum: ["xlsx", "pdf", "docx"],
        },
        source: { type: "string", enum: ["data", "conversation", "draft"], description: "data: bảng ERP; conversation: câu trả lời có sẵn; draft: văn bản mới do người dùng yêu cầu soạn." },
        sourceMessageId: { type: "string", description: "ID câu trả lời cần xuất, chỉ dùng ID có trong hội thoại. Bỏ trống để dùng nội dung gần nhất." },
        content: { type: "string", description: "Toàn bộ nội dung văn bản khi source=draft, tối đa 60000 ký tự. Có thể dùng tiêu đề, danh sách và bảng Markdown. Không truyền với source=data/conversation." },
        title: {
          type: "string",
          description: "Tiêu đề ngắn cho báo cáo và tên tệp; có thể bỏ trống để backend tự đặt.",
        },
      },
      required: ["format"],
    },
  },
  {
    name: "search_knowledge",
    description:
      "Tra cứu tài liệu nghiệp vụ nội bộ (quy trình, hướng dẫn, quy định thuế, chính sách kế toán). " +
      "Tìm thêm căn cứ và đối chiếu tình huống thực tế; có thể tìm lại với từ khóa khác khi đoạn trước chưa đủ căn cứ.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Nội dung cần tìm kiếm trong tài liệu nghiệp vụ.",
        },
        documentIds: {
          type: "array", items: { type: "string" }, maxItems: 20,
          description: "Mặc định bỏ trống để tìm toàn bộ Kho tri thức được phép, không chép bộ lọc từ câu trả lời cũ. Chỉ lọc khi người dùng yêu cầu chỉ dùng tài liệu đã biết hoặc để tìm sâu trong nguồn vừa tìm được ở lượt hiện tại. Không tự tạo ID.",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "manage_dynamic_dashboard",
    description:
      "Đọc, tạo hoặc cập nhật Dashboard động bằng hợp đồng QueryPlan chung. " +
      "Khi update, gọi action=read trong cùng lượt, dùng id trả về làm targetDashboard rồi gửi phần cấu hình cần thay đổi. " +
      "Create/update chỉ được lưu sau khi Admin xác nhận.",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          description: "read để lấy cấu hình hiện tại; create để tạo mới; update để sửa đúng Dashboard đã có.",
          enum: ["read", "create", "update"],
        },
        targetDashboard: {
          type: "string",
          description: "ID, slug hoặc tiêu đề chính xác của Dashboard; bắt buộc với read và update.",
        },
        title: {
          type: "string",
          description: "Tiêu đề của Dashboard (vd: Tổng quan Công việc & Hiệu suất SLA).",
        },
        description: {
          type: "string",
          description: "Mô tả ngắn về mục đích và ý nghĩa các chỉ số trên dashboard.",
        },
        domain: {
          type: "string",
          description: "Phân hệ nghiệp vụ chính của dashboard.",
          enum: ["crm", "contracts", "tasks", "finance", "hr", "system"],
        },
        widgets: {
          ...getDashboardWidgetsJsonSchema(),
          description:
            "Danh sách widget đầy đủ theo hợp đồng chung; không dùng SQL. Trường hiển thị hợp lệ theo resource: " +
            describeAiReadResultFields() +
            ". Khả năng tổng hợp: " + describeAggregateCapabilities() +
            ". Thống kê số việc theo nhân viên dùng task aggregate={operation:'groupBy',field:'workerId'}, limit=10, orderDirection=desc. " +
            "workerId là executorId nếu có, còn lại assigneeId; kết quả nhóm có workerId, label (tên nhân viên từ DB), value (số việc). Bảng dùng columns key=label/value. " +
            TASK_PERFORMANCE_CHART_GUIDANCE + " " +
            "Table có các chức năng tùy chọn độc lập trong displayConfig: pagination, sorting, exportExcel (boolean) và filters (danh sách key, [] tắt). Chỉ bật các chức năng người dùng yêu cầu; bảng mới mặc định tắt. Chỉ bảng + Excel: pagination:false,sorting:false,filters:[],exportExcel:true. Bỏ chức năng bằng false/[], giữ nguyên bảng và cấu hình khác. " +
            "Có line_chart, area_chart, stacked_bar. Cột/đường/miền hỗ trợ 1–6 series; stacked_bar cần 2–6, donut 1. Series key duy nhất, không trùng categoryField; valueField là trường số nguồn. Có thể khai báo queryPlan/parametersSchema riêng cho mỗi series (groupBy dùng valueField=value, key riêng). categoryOrder=asc cho trục thời gian. " +
            "Metric hỗ trợ comparison:{mode:'previous_period'|'previous_year',favorable:'increase'|'decrease'|'neutral'}, trend:{points:6}; cần period YYYY-MM hoặc date YYYY-MM-DD được resource hỗ trợ; false gỡ. Attendance cần attendanceStatus/workMode cụ thể. " +
            "Table.columns có hidden, thứ tự mảng là thứ tự cột; columnPicker:true cho phép người xem tùy chỉnh cột, exportPdf:true bật PDF riêng từng bảng. Liên kết dòng bảng được backend tạo theo nguồn và quyền người xem. Chỉ số và biểu đồ dùng displayConfig.drillDown để bật hoặc tắt xem dữ liệu chi tiết. " +
            "pagination:false hiển thị toàn bộ kết quả đã lọc; pagination:true dùng pageSize hoặc queryPlan.limit làm số dòng mỗi trang. Không cần parametersSchema cho bộ lọc riêng của bảng. Các bộ lọc hỗ trợ: " + describeDashboardTableFilters() + ". " +
            "Khi có bộ lọc chung period, widget cần queryPlan.period='{{period}}' và parametersSchema={type:'object',properties:{period:{type:'string'}},required:[]}.",
        } as FunctionParameter,
        filters: {
          ...getDashboardFiltersJsonSchema(),
          description:
            "Bộ lọc chung cho nhiều widget; bộ lọc riêng của bảng đã có sẵn. Hỗ trợ type period/date/text/select/department/employee; select cần options:[{label,value}], department lấy lựa chọn từ DB theo quyền. Mỗi filter phải khai báo trong parametersSchema và được queryPlan tham chiếu qua {{key}}. " +
            "Bộ lọc Kỳ dùng key=period, type=period, default=all_time; widget phải có queryPlan.period='{{period}}' và parametersSchema.properties.period={type:'string'}. Không đặt default=all_time thành kỳ cố định trong queryPlan. " + DASHBOARD_EMPLOYEE_FILTER_GUIDANCE,
        } as FunctionParameter,
      },
      required: ["action"],
    },
  },
];

export type AiToolDeclaration = FunctionDeclaration;

export type AiToolSchemaProvider = "gemini" | "openai" | "groq" | "ollama" | "openrouter";

/**
 * `query_records.action` chỉ có duy nhất giá trị `read`. Provider không cần
 * bắt model nhỏ sinh lại hằng số này; canonical normalizer sẽ bổ sung trước
 * khi Zod và Policy Engine xử lý.
 */
function getProviderRequiredFields(fn: FunctionDeclaration): string[] | undefined {
  const required = fn.parameters.required;
  if (!required) return undefined;
  if (fn.name !== "query_records") return [...required];
  return required.filter((field) => field !== "action");
}

/**
 * Chuyển đổi sang format Gemini API (tools.function_declarations).
 *
 * Gemini chỉ hỗ trợ một tập con của JSON Schema. Zod sinh ra một số
 * keyword hợp lệ với JSON Schema/OpenAI nhưng Gemini từ chối, đặc biệt
 * là `additionalProperties` và enum không phải chuỗi. Adapter này chỉ
 * chuyển dialect của provider; Zod contract chung vẫn là lớp validation
 * chính xác trước khi backend lưu dashboard.
 */
export function toGeminiFunctionDeclarations(tools: FunctionDeclaration[]) {
  return [{
    function_declarations: tools.map((fn) => ({
      name: fn.name,
      description: fn.description,
      parameters: toGeminiParameterSchema({
        ...fn.parameters,
        properties: Object.fromEntries(Object.entries(fn.parameters.properties).map(([key, parameter]) => {
          if (fn.name === "manage_dynamic_dashboard" && (key === "widgets" || key === "filters")) {
            return [key, {
              type: "string",
              description: `${COMPACT_DASHBOARD_PARAMETERS[key].description} ${parameter.description ?? ""} Truyền mảng dưới dạng chuỗi JSON hợp lệ.`,
            }];
          }
          return [key, parameter];
        })),
        required: getProviderRequiredFields(fn),
      } as FunctionParameter),
    })),
  }];
}

const GEMINI_UNSUPPORTED_SCHEMA_KEYS = new Set([
  "$schema",
  "additionalProperties",
  "propertyNames",
]);

function toGeminiParameterSchema(schema: FunctionParameter): FunctionParameter {
  const converted: FunctionParameter = {};

  for (const [key, value] of Object.entries(schema)) {
    if (GEMINI_UNSUPPORTED_SCHEMA_KEYS.has(key)) continue;

    if (key === "type" && Array.isArray(value) && value.includes("null")) {
      const nonNullTypes = value.filter((item) => item !== "null");
      // Gemini's OpenAPI Schema uses a scalar type + nullable, not a JSON
      // Schema type array. Required nullable classifier fields need this too.
      if (nonNullTypes.length === 1) {
        converted.type = nonNullTypes[0];
        converted.nullable = true;
        continue;
      }
    }

    if (key === "properties" && value && typeof value === "object" && !Array.isArray(value)) {
      converted.properties = Object.fromEntries(
        Object.entries(value as Record<string, FunctionParameter>).map(([propertyName, propertySchema]) => [
          propertyName,
          toGeminiParameterSchema(propertySchema),
        ]),
      );
      continue;
    }
    if (key === "items" && value && typeof value === "object" && !Array.isArray(value)) {
      converted.items = toGeminiParameterSchema(value as FunctionParameter);
      continue;
    }
    if (key === "anyOf" && Array.isArray(value)) {
      const uniqueBranches = new Map<string, FunctionParameter>();
      for (const item of value) {
        const branch = toGeminiParameterSchema(item as FunctionParameter);
        uniqueBranches.set(JSON.stringify(branch), branch);
      }
      converted.anyOf = [...uniqueBranches.values()];
      continue;
    }
    if (key === "enum" && Array.isArray(value)) {
      // Gemini Schema only accepts string enum values. Exact numeric/boolean
      // constraints are still enforced by the canonical Zod contract.
      const choices = value.filter((item) => item !== null);
      if (choices.length > 0 && choices.every((item) => typeof item === "string")) converted.enum = choices;
      if (value.includes(null)) converted.nullable = true;
      continue;
    }
    converted[key] = value;
  }

  return converted;
}

/**
 * Chuyển đổi sang format OpenAI/Groq API (tools[].function).
 * Hỗ trợ nullable [type, "null"] và enum có null cho các tham số không bắt buộc
 * để tương thích hoàn toàn với engine kiểm tra schema nghiêm ngặt (như Groq Harmony).
 */
const COMPACT_DASHBOARD_PARAMETERS: Readonly<Record<string, FunctionParameter>> = {
  widgets: {
    type: "array",
    items: { type: "object" },
    description:
      "Mảng widget. Mỗi widget cần id, type, title, gridSpan, resultMode, queryPlan và displayConfig. " +
      "type chỉ là metric, bar_chart, donut_chart, line_chart, area_chart, stacked_bar hoặc table; gridSpan.cols chỉ là 3,4,6,8,12. " +
      "queryPlan luôn có resource và action=read; aggregate.groupBy trả trường phân nhóm (aggregate.field) và value, aggregate.count trả value. " +
      "Metric có resultMode=total. Biểu đồ có resultMode=rows, displayConfig.categoryField và series:[{key,name}]. " +
      "Cột/đường/miền có 1–6 series, stacked_bar cần 2–6, donut chỉ 1. Series key duy nhất không trùng categoryField; thêm queryPlan/parametersSchema riêng và valueField nếu cần so sánh nhiều nhóm. Với groupBy dùng valueField=value. categoryOrder=asc cho thời gian. " +
      "Metric: comparison:{mode:'previous_period'|'previous_year',favorable:'increase'|'decrease'|'neutral'}, trend:{points:6} (2–12); cần period YYYY-MM hoặc date YYYY-MM-DD đúng nguồn, attendance phải chọn attendanceStatus/workMode. false gỡ so sánh/xu hướng. " +
      "Table có resultMode=rows, displayConfig.columns:[{key,header}]. Chức năng tùy chọn độc lập: displayConfig.pagination,sorting,exportExcel (boolean), filters (danh sách key, [] tắt); bảng mới mặc định tắt, chỉ bật phần người dùng yêu cầu. Chỉ bảng + Excel: pagination:false,sorting:false,filters:[],exportExcel:true. Bỏ chức năng bằng false/[], giữ nguyên phần khác. pagination:false hiển thị đủ kết quả đã lọc; khi true, pageSize hoặc queryPlan.limit là số dòng mỗi trang. Bộ lọc riêng không cần parametersSchema. " +
      "Cột có hidden; thứ tự columns là thứ tự hiển thị; columnPicker:true bật chọn cột; exportPdf:true bật PDF riêng bảng, false gỡ. Backend tạo liên kết dòng bảng theo nguồn và quyền người xem. displayConfig.drillDown:true bật liên kết chi tiết cho chỉ số và biểu đồ. " +
      "Các bộ lọc bảng hỗ trợ: " + describeDashboardTableFilters() + ". " +
      "Task groupBy workerId đếm theo người thực hiện (executorId nếu có, còn lại assigneeId), limit=10/orderDirection=desc để lấy top 10. Kết quả có workerId, label (tên nhân viên), value; bảng dùng label/value. " +
      TASK_COMPLETION_DESCRIPTION + " " + TASK_PERFORMANCE_CHART_GUIDANCE + " " +
      "Nếu dùng bộ lọc Kỳ, mỗi widget cần queryPlan.period='{{period}}' và parametersSchema:{type:'object',properties:{period:{type:'string'}},required:[]}. Không khai báo filter nếu không cần lọc. " +
      "Metric format chỉ là currency, number hoặc percentage. Invoice sum/average field chỉ là amount, paidAmount hoặc remainingAmount. " +
      "Ví dụ metric hợp lệ: {\"id\":\"overdue_count\",\"type\":\"metric\",\"title\":\"Hóa đơn quá hạn\",\"gridSpan\":{\"cols\":4,\"rows\":1},\"queryPlan\":{\"resource\":\"invoice\",\"action\":\"read\",\"invoiceStatus\":\"OVERDUE\",\"aggregate\":{\"operation\":\"count\"}},\"resultMode\":\"total\",\"displayConfig\":{\"valueField\":\"value\",\"format\":\"number\",\"colorScheme\":\"brand\"}}. Không dùng SQL.",
  },
  filters: {
    type: "array",
    items: { type: "object" },
    description:
      "Mảng bộ lọc chung Dashboard (period/date/text/select/department/employee); bảng đã có bộ lọc riêng. select cần options:[{label,value}], department lấy lựa chọn từ DB theo quyền. Liên kết mỗi key bằng parametersSchema và placeholder {{key}} trong queryPlan. " +
      "Bộ lọc Kỳ: [{\"key\":\"period\",\"type\":\"period\",\"label\":\"Kỳ\",\"default\":\"all_time\"}], " +
      "bắt buộc có widget khai báo parametersSchema.properties.period và queryPlan.period='{{period}}'. " + DASHBOARD_EMPLOYEE_FILTER_GUIDANCE,
  },
};

function getOpenAiWireParameter(
  provider: Exclude<AiToolSchemaProvider, "gemini">,
  fn: FunctionDeclaration,
  key: string,
  parameter: FunctionParameter,
): FunctionParameter {
  if (provider === "ollama" && fn.name === "manage_dynamic_dashboard") {
    return COMPACT_DASHBOARD_PARAMETERS[key] ?? parameter;
  }
  return parameter;
}

export function toOpenAiFunctionDeclarations(
  tools: FunctionDeclaration[],
  provider: Exclude<AiToolSchemaProvider, "gemini"> = "openai",
) {
  return tools.map((fn) => {
    const requiredFields = getProviderRequiredFields(fn);
    const properties: Record<string, unknown> = {};
    for (const [key, prop] of Object.entries(fn.parameters.properties)) {
      const isRequired = requiredFields?.includes(key);
      properties[key] = toOpenAiParameterSchema(
        getOpenAiWireParameter(provider, fn, key, prop),
        Boolean(isRequired),
      );
    }

    return {
      type: "function" as const,
      function: {
        name: fn.name,
        description: fn.description,
        parameters: {
          type: "object",
          properties,
          required: requiredFields,
        },
      },
    };
  });
}

function toOpenAiParameterSchema(
  schema: FunctionParameter,
  isRequired = true,
): Record<string, unknown> {
  const converted: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === "$schema") continue;
    if (key === "properties" && value && typeof value === "object" && !Array.isArray(value)) {
      converted.properties = Object.fromEntries(
        Object.entries(value as Record<string, FunctionParameter>).map(([propertyName, propertySchema]) => [
          propertyName,
          // Nested objects keep the canonical schema unchanged. Optionality is
          // represented by the parent's `required` array, not provider aliases.
          toOpenAiParameterSchema(propertySchema),
        ]),
      );
      continue;
    }
    if (key === "items" && value && typeof value === "object" && !Array.isArray(value)) {
      converted.items = toOpenAiParameterSchema(value as FunctionParameter);
      continue;
    }
    if (key === "anyOf" && Array.isArray(value)) {
      converted.anyOf = value.map((item) =>
        toOpenAiParameterSchema(item as FunctionParameter)
      );
      continue;
    }
    converted[key] = value;
  }

  if (!isRequired) {
    if (typeof converted.type === "string") {
      converted.type = [converted.type, "null"];
    } else if (Array.isArray(converted.type) && !converted.type.includes("null")) {
      converted.type = [...converted.type, "null"];
    } else if (Array.isArray(converted.anyOf)) {
      converted.anyOf = [...converted.anyOf, { type: "null" }];
    }
    if (Array.isArray(converted.enum) && !converted.enum.includes(null)) {
      converted.enum = [...converted.enum, null];
    }
  }
  return converted;
}

/** Single entry point used by provider adapters to compile the shared schema. */
export function compileToolDeclarationsForProvider(
  provider: "gemini",
  tools: FunctionDeclaration[],
): ReturnType<typeof toGeminiFunctionDeclarations>;
export function compileToolDeclarationsForProvider(
  provider: Exclude<AiToolSchemaProvider, "gemini">,
  tools: FunctionDeclaration[],
): ReturnType<typeof toOpenAiFunctionDeclarations>;
export function compileToolDeclarationsForProvider(
  provider: AiToolSchemaProvider,
  tools: FunctionDeclaration[],
): ReturnType<typeof toGeminiFunctionDeclarations> | ReturnType<typeof toOpenAiFunctionDeclarations> {
  return provider === "gemini"
    ? toGeminiFunctionDeclarations(tools)
    : toOpenAiFunctionDeclarations(tools, provider);
}

/**
 * Lọc danh sách tools theo domains mà user được phép truy cập.
 */
export type StaticToolPolicy = {
  domain: AiDomain;
  resource?: PolicyResource;
  action?: PolicyAction;
  allowedRoles?: readonly Role[];
  anyOf?: ReadonlyArray<{
    domain: AiDomain;
    resource: PolicyResource;
    action: PolicyAction;
  }>;
};

export const AI_STATIC_TOOL_POLICIES: Readonly<Record<string, StaticToolPolicy>> = {
  query_records: {
    domain: "system",
    anyOf: getAiReadRequirements(),
  },
  export_report: {
    domain: "system",
  },
  manage_dynamic_dashboard: {
    domain: "system",
    allowedRoles: ["CEO"],
  },
  search_knowledge: { domain: "knowledge" },
};

export function isStaticToolAllowed(
  toolName: string,
  access: AiAccessContext,
): boolean {
  const policy = AI_STATIC_TOOL_POLICIES[toolName];
  if (!policy) return false;
  if (policy.allowedRoles && !policy.allowedRoles.includes(access.role)) return false;
  if (policy.anyOf) {
    return policy.anyOf.some((requirement) =>
      access.allowedDomains.has(requirement.domain) &&
      canAccessResource(access, requirement.resource, requirement.action)
    );
  }
  if (!access.allowedDomains.has(policy.domain)) return false;
  if (policy.resource && policy.action) {
    return canAccessResource(access, policy.resource, policy.action);
  }
  return true;
}

export function filterToolsForAccess(access: AiAccessContext): FunctionDeclaration[] {
  return AI_FUNCTION_DECLARATIONS
    .filter((tool) => isStaticToolAllowed(tool.name, access))
    .map((tool) => {
      if (tool.name !== "query_records") return tool;

      const requirements = AI_STATIC_TOOL_POLICIES[tool.name].anyOf ?? [];
      const allowedRequirements = requirements
        ?.filter((requirement) =>
          access.allowedDomains.has(requirement.domain) &&
          canAccessResource(access, requirement.resource, requirement.action)
        ) ?? [];
      const allowedResources = allowedRequirements.map((requirement) => requirement.resource);

      return {
        ...tool,
        parameters: {
          ...tool.parameters,
          properties: {
            ...tool.parameters.properties,
            resource: {
              ...tool.parameters.properties.resource,
              enum: [...new Set(allowedResources)],
            },
          },
        },
      };
    });
}
