import cron from "node-cron";
import { isSkippedCronResponse, waitForBackend } from "./cron-http.mjs";

const APP_URL = process.env.INTERNAL_APP_URL || "http://localhost:3000";
const CRON_SECRET = process.env.CRON_SECRET || "";

console.log("[CronWorker] Đang chờ backend sẵn sàng...");
try {
  await waitForBackend(APP_URL);
} catch (error) {
  console.error("[CronWorker]", error.message);
  process.exit(1);
}

let pushRunning = false;
let purgeRunning = false;
cron.schedule("0 2 * * 0", async () => {
  if (purgeRunning || !CRON_SECRET) return;
  purgeRunning = true;
  try { await triggerWithRetry("/api/internal/cron/notification-purge", {}); }
  finally { purgeRunning = false; }
}, { timezone: "Asia/Ho_Chi_Minh" });
let leaveApprovalsRunning = false;
async function triggerLeaveApprovalEscalations() {
  if (leaveApprovalsRunning || !CRON_SECRET) return;
  leaveApprovalsRunning = true;
  try { await triggerCronEndpoint("/api/internal/cron/leave-approvals", {}, true); }
  finally { leaveApprovalsRunning = false; }
}
cron.schedule("* * * * *", () => { void triggerLeaveApprovalEscalations(); });
cron.schedule("*/5 * * * * *", async () => {
  if (pushRunning || !CRON_SECRET) return;
  pushRunning = true;
  try { await triggerCronEndpoint("/api/internal/cron/mobile-push", {}, true); }
  finally { pushRunning = false; }
});

if (!CRON_SECRET) {
  console.warn("⚠️ [CronWorker] CẢNH BÁO: CRON_SECRET chưa được cấu hình trong .env! Các request sẽ bị từ chối.");
}

async function triggerCronEndpoint(path, body = {}, quiet = false) {
  const url = `${APP_URL}${path}`;
  const timestamp = new Date().toISOString();
  if (!quiet) console.log(`[${timestamp}] 🚀 [CronWorker] Triggers: ${url}`);

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-cron-secret": CRON_SECRET,
      },
      body: JSON.stringify(body),
      ...(quiet ? { signal: AbortSignal.timeout(180_000) } : {}),
    });

    const responseText = await response.text();
    let data;
    try {
      data = responseText ? JSON.parse(responseText) : null;
    } catch {
      const contentType = response.headers.get("content-type") || "không xác định";
      const preview = responseText.replace(/\s+/g, " ").slice(0, 160);
      throw new Error(
        `HTTP ${response.status} trả về ${contentType}, không phải JSON${preview ? `: ${preview}` : ""}`,
      );
    }

    if (isSkippedCronResponse(response.status, data)) {
      if (!quiet) console.log(`[${timestamp}] ℹ️ [CronWorker] Bỏ qua:`, (data?.data ?? data).message ?? "Job đã được xử lý hoặc đang chạy.");
      return true;
    }
    if (!response.ok) {
      console.error(`[${timestamp}] ❌ [CronWorker] Response (${response.status}):`, JSON.stringify(data));
      return false;
    }
    if (!quiet || data?.data?.processed || data?.data?.failed) {
      console.log(`[${timestamp}] ✅ [CronWorker] Response (${response.status}):`, JSON.stringify(data));
    }
    return true;
  } catch (error) {
    console.error(`[${timestamp}] ❌ [CronWorker] Error calling ${url}:`, error.message);
    return false;
  }
}

function getVietnamScheduleNow() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? 0);
  const weekday = parts.find((part) => part.type === "weekday")?.value;
  return { minutes: hour * 60 + minute, isWeekday: weekday !== "Sat" && weekday !== "Sun" };
}

async function triggerWithRetry(path, body, attempts = 3) {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (await triggerCronEndpoint(path, body)) return;
    if (attempt < attempts) {
      await new Promise((resolve) => setTimeout(resolve, 5_000));
    }
  }
}

console.log("⏰ [CronWorker] KLTN Scheduler Engine Started.");

// Khi worker khởi động sau giờ nhắc việc, kiểm tra lượt nhắc trong ngày.
setTimeout(() => {
  void triggerLeaveApprovalEscalations();
  const { minutes, isWeekday } = getVietnamScheduleNow();
  if (isWeekday && minutes >= 8 * 60 + 30) {
    console.log("🔄 [CronWorker] Kiểm tra lượt nhắc hạn bị bỏ lỡ trong ngày...");
    void triggerWithRetry("/api/internal/cron/task-deadline-reminders", {
      schedulerName: "local-cron-worker-catchup",
    });
  }
  if (minutes >= 7 * 60) void triggerCalendarReminders();
}, 10_000);

// 1. Sinh công việc hàng tháng: Chạy lúc 00:15 ngày 01 hằng tháng
cron.schedule("15 0 1 * *", () => {
  console.log("📅 Running monthly-tasks trigger...");
  triggerCronEndpoint("/api/internal/cron/monthly-tasks", { schedulerName: "docker-cron-worker" });
}, { timezone: "Asia/Ho_Chi_Minh" });

// 2. Chuẩn bị nháp theo hợp đồng, không chốt ngày lập hoặc phát hành MISA.
// Chạy lúc 00:20 ngày 01 hằng tháng.
cron.schedule("20 0 1 * *", () => {
  console.log("🧾 Running monthly-invoices trigger...");
  triggerCronEndpoint("/api/internal/cron/monthly-invoices", { schedulerName: "docker-cron-worker" });
}, { timezone: "Asia/Ho_Chi_Minh" });

// 3. Leo thang vướng mắc: Chạy mỗi giờ một lần vào phút 05
cron.schedule("5 * * * *", () => {
  console.log("⚡ Running stuck-escalation trigger...");
  triggerCronEndpoint("/api/internal/cron/stuck-escalation", { schedulerName: "docker-cron-worker" });
}, { timezone: "Asia/Ho_Chi_Minh" });

// 4. Nhắc hạn công việc: Chạy lúc 08:30 từ thứ Hai đến thứ Sáu.
cron.schedule("30 8 * * 1-5", () => {
  console.log("⏰ Running task-deadline-reminders trigger...");
  triggerCronEndpoint("/api/internal/cron/task-deadline-reminders", { schedulerName: "docker-cron-worker" });
}, { timezone: "Asia/Ho_Chi_Minh" });

// Bắt đầu lúc 07:00 và kiểm tra lại trong ngày nếu lượt trước thất bại hoặc mất lease.
// CronRun bỏ qua ngay khi lượt nhắc lịch của ngày đã thành công.
let calendarRunning = false;
async function triggerCalendarReminders() {
  if (calendarRunning || !CRON_SECRET) return;
  calendarRunning = true;
  try {
    await triggerCronEndpoint("/api/internal/cron/calendar-reminders", { schedulerName: "node-cron-worker" }, true);
  } finally {
    calendarRunning = false;
  }
}
cron.schedule("*/10 7-23 * * *", () => { void triggerCalendarReminders(); }, { timezone: "Asia/Ho_Chi_Minh" });

// 5. Nhắc rà soát hợp đồng: Chạy lúc 08:00 mỗi ngày
cron.schedule("0 8 * * *", () => {
  console.log("📄 Running contract-reminders trigger...");
  triggerCronEndpoint("/api/internal/cron/contract-reminders", { schedulerName: "docker-cron-worker" });
}, { timezone: "Asia/Ho_Chi_Minh" });

// 6. Only consented MISA jobs are published; uncertain requests are polled, never resent.
cron.schedule("* * * * *", () => {
  if (process.env.MISA_TEST_ENABLED === "true") {
    void triggerCronEndpoint("/api/internal/cron/misa-invoice-queue", { schedulerName: "local-cron-worker" });
  }
}, { timezone: "Asia/Ho_Chi_Minh" });

// Durable knowledge PDFs run independently of finance jobs and of an open browser.
let knowledgeRunning = false;
cron.schedule("*/5 * * * * *", async () => {
  if (knowledgeRunning || !CRON_SECRET) return;
  knowledgeRunning = true;
  try { await triggerCronEndpoint("/api/internal/cron/ai-knowledge-ingestion", {}, true); }
  finally { knowledgeRunning = false; }
}, { timezone: "Asia/Ho_Chi_Minh" });

cron.schedule("30 8 * * *", () => {
  void triggerWithRetry("/api/internal/cron/customer-status-reminders", { schedulerName: "docker-cron-worker" });
}, { timezone: "Asia/Ho_Chi_Minh" });
