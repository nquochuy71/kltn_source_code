export const auditModules = {
  AUTH: "Xác thực", ADMIN: "Quản trị", SETTINGS: "Cấu hình", TRASH: "Thùng rác",
  SALES: "Bán hàng", CRM: "Khách hàng", CONTRACTS: "Hợp đồng", FINANCE: "Tài chính",
  TASKS: "Công việc", SERVICES: "Dịch vụ", HR: "Nhân sự", TIMEKEEPING: "Chấm công",
  CALENDAR: "Lịch", CHAT: "Trò chuyện", GOOGLE: "Google", NOTIFICATIONS: "Thông báo",
  DASHBOARD: "Tổng quan", AI: "Trợ lý AI", SYSTEM: "Hệ thống",
} as const;

export type AuditModule = keyof typeof auditModules;
export type AuditKind = "SECURITY" | "BUSINESS" | "TELEMETRY";
export type AuditSeverity = "INFO" | "WARN" | "CRITICAL";

type Rule = {
  key: string;
  prefix?: true;
  module: AuditModule;
  kind: AuditKind;
  severity: AuditSeverity;
  label?: string;
  fields?: readonly string[];
};

const exact = (key: string, module: AuditModule, label: string, kind: AuditKind = "BUSINESS",
  severity: AuditSeverity = "INFO", fields?: readonly string[]): Rule =>
  ({ key, module, label, kind, severity, fields });

const group = (key: string, module: AuditModule, kind: AuditKind = "BUSINESS", severity: AuditSeverity = "INFO"): Rule =>
  ({ key, prefix: true, module, kind, severity });

export const auditRules: readonly Rule[] = [
  exact("auth.login.success", "AUTH", "Đăng nhập thành công", "SECURITY", "INFO", ["channel"]),
  exact("auth.login.failed", "AUTH", "Đăng nhập thất bại", "SECURITY", "WARN", ["channel", "reason"]),
  exact("auth.logout", "AUTH", "Đăng xuất", "SECURITY", "INFO", ["channel"]),
  exact("trash.record.restore", "TRASH", "Khôi phục bản ghi", "BUSINESS", "INFO", ["count", "ids"]),
  exact("trash.record.permanent_delete", "TRASH", "Xóa vĩnh viễn bản ghi", "SECURITY", "CRITICAL", ["count", "ids"]),
  exact("settings.company.update", "SETTINGS", "Cập nhật hồ sơ công ty", "BUSINESS", "INFO", ["changedFields"]),
  exact("settings.menu.update", "SETTINGS", "Cập nhật menu hệ thống", "BUSINESS", "INFO", ["hiddenCount", "roleConfigCount", "userConfigCount"]),
  exact("settings.menu.reset", "SETTINGS", "Đặt lại menu mặc định"),
  ...(["create", "update", "delete"] as const).flatMap((verb) => {
    const label = { create: "Tạo", update: "Cập nhật", delete: "Xóa" }[verb];
    const severity = verb === "delete" ? "WARN" : "INFO";
    return [
      exact("org.department." + verb, "SETTINGS", label + " phòng ban", "BUSINESS", severity, ["name", "code"]),
      exact("org.position." + verb, "SETTINGS", label + " chức vụ", "BUSINESS", severity, ["name", "code"]),
    ];
  }),
  exact("user.create", "ADMIN", "Tạo tài khoản", "SECURITY"),
  exact("user.update", "ADMIN", "Cập nhật tài khoản", "SECURITY"),
  exact("user.delete", "ADMIN", "Xóa mềm tài khoản", "SECURITY", "WARN"),
  exact("user.toggle_active", "ADMIN", "Đổi trạng thái tài khoản", "SECURITY", "WARN"),
  exact("rbac.update_group_permissions", "ADMIN", "Cập nhật quyền của nhóm", "SECURITY", "CRITICAL"),
  exact("rbac.assign_group_members", "ADMIN", "Cập nhật thành viên nhóm quyền", "SECURITY", "WARN"),
  exact("rbac.create_group", "ADMIN", "Tạo nhóm quyền", "SECURITY", "WARN"),
  exact("rbac.update_group", "ADMIN", "Cập nhật nhóm quyền", "SECURITY", "WARN"),
  exact("rbac.delete_group", "ADMIN", "Xóa nhóm quyền", "SECURITY", "CRITICAL"),
  exact("settings.email.updated", "SETTINGS", "Cập nhật cấu hình email", "SECURITY", "WARN"),
  exact("settings.email.connection_tested", "SETTINGS", "Kiểm tra kết nối email", "SECURITY"),
  exact("settings.email.tested", "SETTINGS", "Gửi email kiểm tra", "SECURITY"),
  exact("user.reset_password", "ADMIN", "Đặt lại mật khẩu", "SECURITY", "WARN", ["revokedMobileSessions"]),
  exact("user.password.self_change", "ADMIN", "Đổi mật khẩu", "SECURITY", "WARN"),
  exact("rbac.update_user_exceptions", "ADMIN", "Cập nhật ngoại lệ quyền", "SECURITY", "CRITICAL"),
  exact("doc_template.update", "SETTINGS", "Cập nhật mẫu tài liệu", "BUSINESS", "WARN"),
  exact("doc_template.rollback", "SETTINGS", "Quay lại phiên bản mẫu tài liệu", "BUSINESS", "WARN"),
  exact("doc_template.restore", "SETTINGS", "Khôi phục mẫu tài liệu", "BUSINESS", "WARN"),
  exact("finance.invoice.createDraft", "FINANCE", "Tạo hóa đơn nháp", "BUSINESS", "INFO", ["source"]),
  exact("contract.status", "CONTRACTS", "Đổi trạng thái hợp đồng"),
  exact("lead.convert", "SALES", "Chuyển đổi cơ hội bán hàng"),
  exact("ai.settings.update", "AI", "Cập nhật cấu hình AI", "SECURITY", "WARN"),
  exact("ai.provider.test", "AI", "Kiểm tra kết nối AI", "SECURITY", "WARN"),
  exact("ai.finance.dunning_draft_generated", "FINANCE", "Soạn nháp nhắc nợ hóa đơn"),
  exact("ai.provider.fallback", "AI", "Chuyển nhà cung cấp AI", "TELEMETRY", "WARN"),
  exact("ai.provider.synthesis_failed", "AI", "Tổng hợp AI thất bại", "TELEMETRY", "WARN"),
  exact("ai.request.failed", "AI", "Yêu cầu AI thất bại", "TELEMETRY", "WARN"),
  exact("customer.pause.reminder", "CRM", "Nhắc rà soát khách hàng tạm ngưng", "TELEMETRY"),
  exact("mobile.push.register", "NOTIFICATIONS", "Đăng ký thông báo trên mobile", "TELEMETRY"),
  exact("sales.lead.create", "SALES", "Tạo cơ hội bán hàng", "BUSINESS", "INFO", ["status", "assigneeId", "source"]),
  exact("sales.lead.quick_note", "SALES", "Ghi chú cơ hội bán hàng", "BUSINESS", "INFO"),
  exact("crm.attachment.download", "CRM", "Tải tài liệu hồ sơ khách hàng", "BUSINESS", "INFO"),
  exact("sales.lead.update", "SALES", "Cập nhật cơ hội bán hàng", "BUSINESS", "INFO",
    ["changedFields", "previousVatPercent", "vatPercent", "previousDiscountPercent", "discountPercent",
      "previousAssigneeId", "assigneeId", "previousItemsCount", "itemsCount"]),
  exact("sales.lead.delete", "SALES", "Xóa mềm cơ hội", "BUSINESS", "WARN", ["status"]),
  exact("sales.quote.save", "SALES", "Lưu báo giá", "BUSINESS", "INFO",
    ["itemsCount", "subtotal", "grandTotal", "vatPercent", "discountPercent", "paymentTermsChanged"]),
  exact("sales.quote.export_docx", "SALES", "Tạo tệp báo giá DOCX", "BUSINESS", "INFO", ["quoteNumber", "grandTotal", "qrEmbedded"]),
  exact("sales.quote.email.requested", "SALES", "Tiếp nhận gửi báo giá", "BUSINESS", "INFO", ["recipient", "subject", "requestId"]),
  exact("sales.quote.email.sent", "SALES", "Gửi báo giá qua email", "BUSINESS", "INFO", ["recipient", "subject", "requestId", "providerMessageId"]),
  exact("sales.quote.email.failed", "SALES", "Gửi báo giá chưa thành công", "BUSINESS", "WARN", ["recipient", "subject", "requestId", "errorCode"]),
  exact("sales.quote.email.stage_update_failed", "SALES", "Email báo giá đã gửi, cần kiểm tra giai đoạn cơ hội", "BUSINESS", "WARN", ["requestId"]),
  exact("crm.customer.import", "CRM", "Nhập khách hàng từ Excel", "BUSINESS", "INFO",
    ["totalRows", "okCount", "createdCount", "updatedCount", "failedCount"]),
  exact("finance.statement.reconcile_batch", "FINANCE", "Đối soát sao kê ngân hàng", "BUSINESS", "INFO",
    ["totalRows", "successCount", "failureCount"]),
  ...(["save", "default", "delete"] as const).map((verb) => exact(
    "bankAccount." + verb, "SETTINGS",
    { save: "Lưu tài khoản ngân hàng", default: "Đặt tài khoản ngân hàng mặc định", delete: "Xóa tài khoản ngân hàng" }[verb],
    "SECURITY", verb === "delete" ? "CRITICAL" : "WARN", ["bankName", "accountType", "accountNumberMasked", "active", "isDefault"],
  )),
  exact("lead.updateStatus", "SALES", "Chuyển trạng thái cơ hội"),
  exact("lead.cancelItem", "SALES", "Hủy dịch vụ trong báo giá", "BUSINESS", "WARN"),
  exact("lead.restoreItem", "SALES", "Khôi phục dịch vụ trong báo giá"),
  exact("customer.create", "CRM", "Tạo khách hàng"),
  exact("customer.update", "CRM", "Cập nhật khách hàng"),
  exact("customer.delete", "CRM", "Xóa mềm khách hàng", "BUSINESS", "CRITICAL"),
  exact("customer.status", "CRM", "Đổi trạng thái khách hàng", "BUSINESS", "WARN"),
  exact("customer.reviewed", "CRM", "Xác nhận rà soát hồ sơ"),
  exact("customer.pipeline", "CRM", "Cập nhật giai đoạn khách hàng"),
  exact("contact.add", "CRM", "Thêm người liên hệ"),
  exact("contact.remove", "CRM", "Xóa người liên hệ"),
  exact("attachment.upload", "CRM", "Tải lên tài liệu khách hàng"),
  exact("customer.onboarding.status", "CRM", "Cập nhật trạng thái tiếp nhận"),
  exact("customer.onboarding.doc.add", "CRM", "Thêm hồ sơ tiếp nhận"),
  exact("customer.onboarding.doc.status", "CRM", "Cập nhật hồ sơ tiếp nhận"),
  exact("customer.onboarding.doc.delete", "CRM", "Xóa hồ sơ tiếp nhận", "BUSINESS", "WARN"),
  exact("customer_service.status", "CRM", "Cập nhật trạng thái dịch vụ khách hàng"),
  exact("customer.activate_all", "CRM", "Kích hoạt các dịch vụ khách hàng"),
  exact("customer.services.sync_from_contract", "CRM", "Đồng bộ dịch vụ từ hợp đồng"),
  exact("contract.create", "CONTRACTS", "Tạo hợp đồng"),
  exact("contract.update", "CONTRACTS", "Cập nhật hợp đồng"),
  exact("contract.renew", "CONTRACTS", "Gia hạn hợp đồng"),
  exact("contract.terminate", "CONTRACTS", "Chấm dứt hợp đồng", "BUSINESS", "CRITICAL"),
  exact("contract.delete", "CONTRACTS", "Xóa mềm hợp đồng", "BUSINESS", "CRITICAL"),
  exact("contract.unlock", "CONTRACTS", "Mở khóa hợp đồng", "BUSINESS", "WARN"),
  exact("contract.generateDoc", "CONTRACTS", "Tạo tài liệu hợp đồng"),
  exact("contract.uploadDoc", "CONTRACTS", "Tải lên tài liệu hợp đồng"),
  exact("contract.deleteDoc", "CONTRACTS", "Xóa tài liệu hợp đồng", "BUSINESS", "WARN"),
  exact("finance.invoice.saveDraft", "FINANCE", "Lưu hóa đơn nháp"),
  exact("finance.invoice.confirm", "FINANCE", "Xác nhận hóa đơn"),
  exact("finance.invoice.resetToDraft", "FINANCE", "Đưa hóa đơn về bản nháp", "BUSINESS", "WARN"),
  exact("finance.openingBalance.create", "FINANCE", "Ghi số dư đầu kỳ"),
  exact("finance.invoice.reminder_email_sent", "FINANCE", "Gửi email nhắc nợ"),
  exact("finance.payment.recorded", "FINANCE", "Ghi nhận thanh toán"),
  exact("finance.payment.reversed", "FINANCE", "Đảo giao dịch thanh toán", "BUSINESS", "CRITICAL"),
  exact("finance.recurringInvoices.generate", "FINANCE", "Sinh hóa đơn định kỳ"),
  exact("finance.transfer.paymentRequestCreated", "FINANCE", "Tạo yêu cầu chuyển khoản"),
  exact("finance.transfer.received", "FINANCE", "Nhận giao dịch chuyển khoản"),
  exact("finance.transfer.autoRecorded", "FINANCE", "Tự động ghi nhận chuyển khoản"),
  exact("finance.transfer.reconciled", "FINANCE", "Đối soát chuyển khoản"),
  exact("finance.misa.previewDraft", "FINANCE", "Xem trước hóa đơn nháp MISA"),
  exact("finance.misa.prepare", "FINANCE", "Chuẩn bị hóa đơn MISA"),
  exact("finance.misa.preview", "FINANCE", "Xem trước hóa đơn MISA"),
  exact("finance.misa.queued", "FINANCE", "Đưa hóa đơn MISA vào hàng đợi"),
  exact("finance.misa.issued", "FINANCE", "Phát hành hóa đơn MISA"),
  exact("finance.misa.rejected", "FINANCE", "Hóa đơn MISA bị từ chối", "BUSINESS", "WARN"),
  exact("finance.misa.unknown", "FINANCE", "Chưa xác định kết quả phát hành MISA", "BUSINESS", "WARN"),
  exact("finance.misa.statusChecked", "FINANCE", "Tra cứu trạng thái hóa đơn MISA"),
  exact("finance.misa.queueRejected", "FINANCE", "Từ chối xếp hàng hóa đơn MISA", "BUSINESS", "WARN"),
  exact("finance.misa.download", "FINANCE", "Tải tài liệu hóa đơn MISA"),
  exact("finance.misa.publishRequested", "FINANCE", "Yêu cầu phát hành hóa đơn MISA"),
  exact("ops.lockPeriod", "TASKS", "Khóa kỳ vận hành", "BUSINESS", "WARN", ["customerId","categoryId","period","lockedAt"]),
  exact("ops.unlockPeriod", "TASKS", "Mở khóa kỳ vận hành", "BUSINESS", "WARN"),
  exact("ops.generateMonthlyTasks", "TASKS", "Sinh công việc hàng tháng"),
  exact("ops.generateForCustomer", "TASKS", "Sinh công việc cho khách hàng"),
  exact("ops.generateForService", "TASKS", "Sinh công việc theo dịch vụ", "BUSINESS", "INFO", ["customerId","period","created"]),
  exact("ops.startTask", "TASKS", "Bắt đầu công việc", "BUSINESS", "INFO", ["title","customerId","period","previousStatus"]),
  exact("ops.pauseTask", "TASKS", "Tạm dừng công việc", "BUSINESS", "INFO", ["title","customerId","period","previousStatus"]),
  exact("ops.resumeTask", "TASKS", "Tiếp tục công việc", "BUSINESS", "INFO", ["title","customerId","period","previousStatus"]),
  exact("ops.docsReceived", "TASKS", "Xác nhận đã nhận tài liệu", "BUSINESS", "INFO", ["title","customerId","period","previousStatus"]),
  exact("ops.resetTaskToTodo", "TASKS", "Đưa công việc về Cần làm", "BUSINESS", "INFO", ["title","customerId","period","previousStatus"]),
  exact("ops.updateTaskStatusInProgress", "TASKS", "Chuyển công việc sang Đang làm", "BUSINESS", "INFO", ["title","customerId","period","previousStatus"]),
  exact("ops.waitForDocs", "TASKS", "Chuyển sang chờ tài liệu"),
  exact("ops.markStuck", "TASKS", "Báo vướng mắc", "BUSINESS", "WARN"),
  exact("ops.escalateStuck", "TASKS", "Chuyển cấp xử lý vướng mắc", "BUSINESS", "WARN"),
  exact("ops.resolveStuck", "TASKS", "Giải quyết vướng mắc"),
  exact("ops.approveGateTask", "TASKS", "Duyệt công việc"),
  exact("ops.revertTask", "TASKS", "Trả công việc về xử lý", "BUSINESS", "WARN"),
  exact("ops.submitTaskForReview", "TASKS", "Nộp hồ sơ kiểm duyệt", "BUSINESS", "INFO", ["title","customerId","period","deliverablesCount"]),
  exact("ops.toggleChecklist", "TASKS", "Đổi trạng thái checklist"),
  exact("ops.addChecklistItem", "TASKS", "Thêm mục checklist"),
  exact("ops.deleteChecklistItem", "TASKS", "Xóa mục checklist"),
  exact("ops.addTaskComment", "TASKS", "Thêm bình luận công việc"),
  exact("ops.updateTaskDetail", "TASKS", "Cập nhật chi tiết công việc"),
  exact("tasks.adhoc.create", "TASKS", "Tạo công việc phát sinh", "BUSINESS", "INFO", ["title","period","customerId","assigneeIds","subtasksCount","createdCount","createdTaskIds","meetingInviteId","meetingActionKey"]),
  exact("task.update", "TASKS", "Cập nhật công việc", "BUSINESS", "INFO", ["changedFields","childrenChanged","title","period","customerId","managerId","assigneeId","dueAt"]),
  exact("task.assign_executor", "TASKS", "Đổi người thực hiện", "BUSINESS", "INFO", ["executorId","parentTaskId"]),
  exact("task.assign_all_steps", "TASKS", "Gán người thực hiện cho các bước", "BUSINESS", "INFO", ["executorId","updatedCount"]),
  exact("task.bulk_assign", "TASKS", "Phân công hàng loạt", "BUSINESS", "INFO", ["updatedCount","taskIds","assigneeId"]),
  exact("task.bulk_due_date", "TASKS", "Đổi hạn hàng loạt", "BUSINESS", "INFO", ["updatedCount","taskIds","dueAt"]),
  exact("task.delete", "TASKS", "Xóa mềm công việc", "BUSINESS", "WARN", ["title","period","customerId","affectedCount"]),
  exact("task.deleteMany", "TASKS", "Xóa mềm nhiều công việc", "BUSINESS", "WARN", ["affectedCount","taskSample"]),
  exact("tasks.uploadDeliverable", "TASKS", "Tải lên sản phẩm công việc"),
  exact("tasks.addDeliverableLink", "TASKS", "Thêm liên kết sản phẩm"),
  exact("tasks.removeDeliverable", "TASKS", "Xóa sản phẩm công việc", "BUSINESS", "WARN"),
  exact("tasks.toggleDeliverableFinal", "TASKS", "Cập nhật trạng thái sản phẩm"),
  exact("tasks.handoverToCustomer", "TASKS", "Bàn giao sản phẩm cho khách hàng"),
  exact("tasks.downloadDeliverable", "TASKS", "Tải sản phẩm công việc"),
  // Display reassignments already recorded by the retired AI monitoring feature.
  exact("task.executor.reassign_from_operational_risk", "TASKS", "Điều phối lại người thực hiện", "BUSINESS", "WARN"),
  exact("ops.setGateEnabled", "TASKS", "Đổi cấu hình cửa khóa", "SECURITY", "WARN"),
  exact("ops.setCategoryGateEnabled", "TASKS", "Đổi cấu hình cửa khóa danh mục", "SECURITY", "WARN"),
  exact("ops.stage.toggleEnforceGate", "TASKS", "Đổi cấu hình cửa khóa giai đoạn", "SECURITY", "WARN", ["name","categoryId","enforcePrevGate"]),
  exact("ops.category.create", "TASKS", "Tạo danh mục SOP", "BUSINESS", "INFO", ["code","name","active"]),
  exact("ops.category.update", "TASKS", "Cập nhật danh mục SOP", "BUSINESS", "INFO", ["code","name","active"]),
  exact("ops.stage.create", "TASKS", "Tạo giai đoạn SOP", "BUSINESS", "INFO", ["categoryId","name","order","active","enforcePrevGate"]),
  exact("ops.stage.update", "TASKS", "Cập nhật giai đoạn SOP", "BUSINESS", "INFO", ["categoryId","name","order","active","enforcePrevGate"]),
  exact("ops.template.create", "TASKS", "Tạo đầu việc chuẩn", "BUSINESS", "INFO", ["stageId","title","isGate","active"]),
  exact("ops.template.update", "TASKS", "Cập nhật đầu việc chuẩn", "BUSINESS", "INFO", ["stageId","title","isGate","active"]),
  exact("service_catalog.stage.toggle", "SERVICES", "Đổi giai đoạn áp dụng cho dịch vụ", "BUSINESS", "INFO", ["stageId","enabled"]),
  exact("service_catalog.template.toggle", "SERVICES", "Đổi đầu việc áp dụng cho dịch vụ", "BUSINESS", "INFO", ["templateId","enabled"]),
  exact("service_catalog.create", "SERVICES", "Tạo danh mục dịch vụ"),
  exact("service_catalog.update", "SERVICES", "Cập nhật danh mục dịch vụ"),
  exact("service_catalog.delete", "SERVICES", "Xóa danh mục dịch vụ", "BUSINESS", "WARN"),
  exact("settings.custom_field.create", "SETTINGS", "Tạo trường tùy chỉnh", "BUSINESS", "INFO", ["targetEntity","fieldKey","fieldLabel","fieldType"]),
  exact("settings.custom_field.update", "SETTINGS", "Cập nhật trường tùy chỉnh", "BUSINESS", "INFO", ["targetEntity","fieldKey","fieldLabel","fieldType"]),
  exact("settings.custom_field.delete", "SETTINGS", "Xóa trường tùy chỉnh", "BUSINESS", "WARN", ["targetEntity","fieldKey","fieldLabel","fieldType"]),
  exact("settings.custom_field.toggle", "SETTINGS", "Đổi trạng thái trường tùy chỉnh", "BUSINESS", "INFO", ["targetEntity","fieldKey","active"]),
  exact("employee.profile.upsert", "HR", "Lưu hồ sơ nhân viên"),
  exact("employee.profile.self_update", "HR", "Cập nhật hồ sơ cá nhân"),
  exact("employee.avatar.self_update", "HR", "Đổi ảnh đại diện"),
  exact("leave.history.snapshot_backfill", "HR", "Đồng bộ lịch sử nghỉ phép"),
  exact("hr.leave-type.upsert", "HR", "Lưu loại nghỉ phép"),
  exact("attendance.checkin", "TIMEKEEPING", "Chấm công vào"),
  exact("attendance.checkout", "TIMEKEEPING", "Chấm công ra"),
  exact("timekeeping.settings.create", "TIMEKEEPING", "Tạo cấu hình chấm công", "SECURITY", "WARN"),
  exact("timekeeping.settings.update", "TIMEKEEPING", "Cập nhật cấu hình chấm công", "SECURITY", "WARN"),
  exact("timekeeping.settings.toggle", "TIMEKEEPING", "Đổi trạng thái cấu hình chấm công", "SECURITY", "WARN"),
  exact("timekeeping.calendar.upsert", "TIMEKEEPING", "Lưu lịch chấm công", "SECURITY", "WARN"),
  exact("timekeeping.calendar.delete", "TIMEKEEPING", "Xóa lịch chấm công", "SECURITY", "WARN"),
  exact("calendar.event.create", "CALENDAR", "Tạo sự kiện lịch", "BUSINESS", "INFO", ["title"]),
  exact("calendar.event.update", "CALENDAR", "Cập nhật sự kiện lịch", "BUSINESS", "INFO", ["title"]),
  exact("calendar.event.delete", "CALENDAR", "Xóa sự kiện lịch", "BUSINESS", "INFO", ["title"]),
  exact("chat.meet.create", "CHAT", "Tạo cuộc họp"),
  exact("chat.attachment.upload", "CHAT", "Tải tệp lên hội thoại"),
  exact("chat.attachment.summarized", "CHAT", "Tóm tắt tệp hội thoại"),
  exact("chat.meeting_minutes.created", "CHAT", "Tạo bản nháp biên bản họp"),
  exact("chat.meeting_minutes.approved", "CHAT", "Duyệt biên bản họp"),
  exact("chat.meeting_minutes.reference_linked", "CHAT", "Liên kết hồ sơ ERP với biên bản họp"),
  exact("chat.meeting_minutes.reference_unlinked", "CHAT", "Gỡ liên kết hồ sơ khỏi biên bản họp"),
  exact("google.oauth.connect", "GOOGLE", "Kết nối Google", "SECURITY", "WARN"),
  exact("google.oauth.settings.update", "GOOGLE", "Cập nhật kết nối Google", "SECURITY", "WARN"),
  exact("google.oauth.disconnect", "GOOGLE", "Ngắt kết nối Google", "SECURITY", "WARN"),
  exact("notifications.preferences.update", "NOTIFICATIONS", "Cập nhật tùy chọn thông báo"),
  exact("dashboard.table.export", "DASHBOARD", "Xuất bảng dữ liệu"),
  exact("ai.mutation.cancel", "AI", "Hủy đề xuất thay đổi dữ liệu AI"),
  exact("ai.dashboard.update", "AI", "Cập nhật bảng điều khiển qua AI"),
  // Keep labels for historical audit events after removing AI operational monitoring.
  exact("ai.operational_monitor.scan.request", "AI", "Yêu cầu quét rủi ro vận hành"),
  exact("ai.operational_monitor.scan.stop", "AI", "Dừng quét rủi ro vận hành"),
  exact("ai.operational_monitor.scan", "AI", "Hoàn tất quét rủi ro vận hành"),
  exact("ai.operational_message.draft_generated", "AI", "Soạn thông báo vận hành"),
  exact("ai.operational_message.sent_internal", "AI", "Gửi thông báo vận hành"),
  exact("ai.operational_insight.remediation_started", "AI", "Bắt đầu xử lý rủi ro vận hành"),
  exact("ai.knowledge.index", "AI", "Lập chỉ mục kho tri thức"),
  exact("ai.knowledge.processing_failed", "AI", "Xử lý tài liệu tri thức thất bại", "BUSINESS", "WARN"),
  exact("ai.export.create", "AI", "Tạo tệp xuất từ AI"),
  exact("ai.export.download", "AI", "Tải tệp xuất từ AI"),
  exact("ai.conversation.delete", "AI", "Xóa hội thoại AI"),
  exact("ai.request.completed", "AI", "Hoàn tất yêu cầu AI", "TELEMETRY", "INFO"),
  exact("ai.request.rejected", "AI", "Từ chối yêu cầu AI", "TELEMETRY", "WARN"),
  exact("ai.request.classified", "AI", "Phân loại yêu cầu AI", "TELEMETRY", "INFO"),
  exact("service_catalog.active", "SERVICES", "Đổi trạng thái danh mục dịch vụ"),
  exact("dashboard.delete", "DASHBOARD", "Xóa bảng điều khiển", "BUSINESS", "WARN"),
  exact("leave.allocation.create", "HR", "Tạo phân bổ nghỉ phép"),
  exact("leave.allocation.details.update", "HR", "Cập nhật chi tiết phân bổ phép"),
  exact("leave.allocation.update", "HR", "Cập nhật phân bổ phép"),
  exact("leave.attachment.delete", "HR", "Xóa tài liệu nghỉ phép", "BUSINESS", "WARN"),
  exact("leave.attachment.upload", "HR", "Tải lên tài liệu nghỉ phép"),
  exact("leave.draft.delete", "HR", "Xóa bản nháp nghỉ phép"),
  exact("leave.draft.save", "HR", "Lưu bản nháp nghỉ phép"),
  exact("leave.request.create", "HR", "Tạo đơn nghỉ phép"),
  exact("leave.request.escalated", "HR", "Chuyển cấp duyệt nghỉ phép", "BUSINESS", "WARN"),
  exact("leave.request.first_approved", "HR", "Duyệt đơn nghỉ phép bước một"),
  exact("leave.request.approved", "HR", "Duyệt đơn nghỉ phép"),
  exact("leave.request.approved_on_behalf", "HR", "Duyệt thay đơn nghỉ phép", "BUSINESS", "INFO", ["approvalReason"]),
  exact("leave.request.rejected", "HR", "Từ chối đơn nghỉ phép", "BUSINESS", "WARN"),
  exact("leave.request.cancelled", "HR", "Hủy đơn nghỉ phép"),
  exact("ai.dashboard.create", "AI", "Tạo bảng điều khiển qua AI"),
  exact("ai.dashboard.delete", "AI", "Xóa bảng điều khiển qua AI", "BUSINESS", "WARN"),
  group("settings.email.", "SETTINGS", "SECURITY", "WARN"),
  { ...group("ai.tool.", "AI", "TELEMETRY"), label: "Chạy công cụ AI", fields: ["domain", "requestId", "tool", "outcome"] },
  group("ai.request.", "AI", "TELEMETRY"),
  { ...group("ai.knowledge.", "AI"), label: "Cập nhật kho tri thức" },
  { ...group("leave.request.", "HR"), label: "Xử lý đơn nghỉ phép" },
  { ...group("leave.allocation.", "HR"), label: "Quản lý phân bổ phép" },
  { ...group("leave.draft.", "HR"), label: "Xử lý bản nháp nghỉ phép" },
  { ...group("leave.attachment.", "HR"), label: "Cập nhật tài liệu nghỉ phép" },
  group("auth.", "AUTH", "SECURITY"), group("user.", "ADMIN", "SECURITY"),
  group("rbac.", "ADMIN", "SECURITY", "WARN"), group("org.", "SETTINGS"),
  group("department.", "SETTINGS"), group("doc_template.", "SETTINGS"),
  group("settings.", "SETTINGS"), group("bankAccount.", "SETTINGS", "SECURITY", "WARN"),
  group("trash.", "TRASH"), group("lead.", "SALES"), group("sales.", "SALES"),
  group("customer.", "CRM"), group("crm.", "CRM"), group("customer_service.", "CRM"),
  group("contact.", "CRM"), group("attachment.", "CRM"), group("contract.", "CONTRACTS"),
  group("finance.", "FINANCE"), group("task.", "TASKS"), group("tasks.", "TASKS"),
  group("ops.", "TASKS"), group("service_catalog.", "SERVICES"), group("hr.", "HR"),
  group("employee.", "HR"), group("leave.", "HR"), group("attendance.", "TIMEKEEPING"),
  group("timekeeping.", "TIMEKEEPING"), group("calendar.", "CALENDAR"), group("chat.", "CHAT"),
  group("google.", "GOOGLE", "SECURITY", "WARN"), group("notifications.", "NOTIFICATIONS"),
  group("dashboard.", "DASHBOARD"), group("ai.", "AI"),
];

export const auditFallback = { module: "SYSTEM", kind: "BUSINESS", severity: "INFO" } as const;

export type AuditMetadata = Record<string, string | number | boolean | null | string[]>;
export type AuditDetailPayload = { summary?: string; meta?: AuditMetadata };

function parseDetail(detail: string | null) {
  try {
    const parsed: unknown = JSON.parse(detail ?? "null");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function selectMetadata(fields: readonly string[], input: object | undefined): AuditMetadata {
  if (!input) return {};
  const values = input as Record<string, unknown>;
  return Object.fromEntries(fields.flatMap<[string, AuditMetadata[string]]>((key) => {
    const value = values[key];
    if (typeof value === "string") return [[key, value.slice(0, 160)]];
    if (typeof value === "number" || typeof value === "boolean" || value === null) return [[key, value]];
    if (Array.isArray(value)) return [[key, value.filter((item): item is string => typeof item === "string")
      .slice(0, 20).map((item) => item.slice(0, 80))]];
    return [];
  }));
}

export function serializeAuditDetail(action: string, detail: AuditDetailPayload) {
  const rule = auditRules.find((item) => item.prefix ? action.startsWith(item.key) : item.key === action);
  const summary = rule?.label ?? "Hoạt động hệ thống";
  const meta = selectMetadata(rule?.fields ?? [], detail.meta);
  const payload = JSON.stringify({ summary, meta });
  return payload.length <= 4000 ? payload : JSON.stringify({ summary });
}

export function formatAuditLogForDisplay(log: { action: string; detail: string | null }, audience: "admin" | "lead" = "admin") {
  const rule = auditRules.find((item) => item.prefix ? log.action.startsWith(item.key) : log.action === item.key);
  const classification = rule ?? auditFallback;
  const actionLabel = rule?.label ?? `Hoạt động · ${auditModules[classification.module]}`;
  const parsed = parseDetail(log.detail);
  const source = parsed?.meta && typeof parsed.meta === "object" ? parsed.meta : parsed;
  const metadata = selectMetadata(rule?.fields ?? [], source ?? undefined);
  if (log.action.startsWith("calendar.event.") && rule?.fields?.includes("title") && !parsed && log.detail) {
    metadata.title = log.detail.slice(0, 160);
  }
  if (log.action === "ops.submitTaskForReview" && !parsed && log.detail) {
    const count = /^deliverables=(\d{1,6})$/.exec(log.detail);
    if (count) metadata.deliverablesCount = Number(count[1]);
  }
  const contractTransition = log.action === "contract.status" && log.detail
    ? /^([A-Z_]{1,24}) → ([A-Z_]{1,24})$/.exec(log.detail)
    : null;
  if (contractTransition) metadata.transition = contractTransition[0];
  let summary = actionLabel;
  if (contractTransition) {
    summary = contractTransition[2] === "ACTIVE" ? "Kích hoạt hiệu lực hợp đồng" : actionLabel;
    summary += " (" + contractTransition[0] + ")";
  }
  if (log.action === "finance.invoice.createDraft") {
    const recurring = metadata.source === "CRON" || metadata.source === "contract" || typeof parsed?.contractId === "string";
    if (recurring) metadata.source = "Từ hợp đồng định kỳ";
    else if (metadata.source === "manual" || metadata.source === "MANUAL" || typeof parsed?.amount === "string") metadata.source = "Tạo thủ công";
    else delete metadata.source;
  }
  if (log.action === "sales.lead.create" && !["Website Lead", "Giới thiệu (Referral)", "Sự kiện Doanh nghiệp", "Cold Call", "Truyền thống"].includes(String(metadata.source))) {
    delete metadata.source;
  }
  if (log.action === "sales.quote.save" && typeof metadata.itemsCount === "number"
    && typeof metadata.grandTotal === "string" && /^-?\d{1,20}$/.test(metadata.grandTotal)) {
    summary = "Lưu báo giá (" + metadata.itemsCount + " dịch vụ · " + BigInt(metadata.grandTotal).toLocaleString("vi-VN") + " đ)";
  }
  if (log.action === "crm.customer.import" && typeof metadata.createdCount === "number"
    && typeof metadata.updatedCount === "number" && typeof metadata.failedCount === "number") {
    summary = "Tạo " + metadata.createdCount + ", cập nhật " + metadata.updatedCount + ", lỗi " + metadata.failedCount + " dòng";
  }
  if (log.action === "finance.statement.reconcile_batch" && typeof metadata.successCount === "number"
    && typeof metadata.failureCount === "number") {
    summary = "Ghi nhận " + metadata.successCount + " giao dịch, bỏ qua/lỗi " + metadata.failureCount;
  }
  if (log.action.startsWith("bankAccount.") && !/^••••(\d{4})?$/.test(String(metadata.accountNumberMasked))) {
    delete metadata.accountNumberMasked;
  }
  if (log.action.startsWith("bankAccount.") && typeof metadata.bankName === "string") {
    summary += " · " + metadata.bankName;
  }
  if (audience === "lead" && log.detail && (
    (log.action === "lead.convert" && log.detail.startsWith("Chốt thành công cơ hội bán hàng.")) ||
    (log.action === "lead.updateStatus" && log.detail.startsWith("Chuyển trạng thái từ [")) ||
    (log.action === "lead.cancelItem" && log.detail.startsWith("Hủy dịch vụ [")) ||
    (log.action === "lead.restoreItem" && log.detail.startsWith("Khôi phục lại dịch vụ ["))
  )) summary = log.detail.slice(0, 400);
  return { module: classification.module, kind: classification.kind, severity: classification.severity,
    actionLabel, summary, metadata };
}
