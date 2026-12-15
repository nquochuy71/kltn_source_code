export const LEAVE_APPROVAL_MODES = {
  NO_VALIDATION: "Không cần phê duyệt",
  EMPLOYEE_APPROVER: "Theo người duyệt của nhân viên",
  TIME_OFF_OFFICER: "Một người duyệt cố định",
} as const;

export type ConfigurableLeaveApprovalMode = keyof typeof LEAVE_APPROVAL_MODES;
// Requests keep their historical approval snapshot until they are resolved.
export type LeaveApprovalMode = ConfigurableLeaveApprovalMode | "BOTH";

export function effectiveLeaveApprovalMode(type: { approvalMode?: LeaveApprovalMode | null; requiresApproval: boolean; timeOffOfficerId?: string | null }, employeeId?: string): ConfigurableLeaveApprovalMode {
  if (type.approvalMode === "NO_VALIDATION") return "NO_VALIDATION";
  if (type.approvalMode === "TIME_OFF_OFFICER" && (!employeeId || type.timeOffOfficerId !== employeeId)) return "TIME_OFF_OFFICER";
  if (type.approvalMode) return "EMPLOYEE_APPROVER";
  return type.requiresApproval ? "EMPLOYEE_APPROVER" : "NO_VALIDATION";
}

export type LeaveTypeDefinition = {
  code: string;
  label: string;
  description: string | null;
  deductAnnualLeave: boolean;
  allocationApprovalRequired?: boolean;
  employeeAllocationRequests?: boolean;
  workCredit: number;
  requiresApproval: boolean;
  approvalMode: ConfigurableLeaveApprovalMode;
  escalationAfterHours?: number;
  timeOffOfficerId: string | null;
  timeOffOfficerName?: string | null;
  isActive: boolean;
  displayOrder: number;
};

export const DEFAULT_LEAVE_TYPES: LeaveTypeDefinition[] = [
  { code: "ANNUAL", label: "Nghỉ phép năm", description: "Trừ quỹ phép năm và ghi nhận một ngày công hưởng phép.", deductAnnualLeave: true, workCredit: 1, requiresApproval: true, approvalMode: "EMPLOYEE_APPROVER", timeOffOfficerId: null, isActive: true, displayOrder: 10 },
  { code: "SICK", label: "Nghỉ ốm", description: "Theo dõi nghỉ ốm riêng trên bảng công, không trừ quỹ phép năm.", deductAnnualLeave: false, workCredit: 0, requiresApproval: true, approvalMode: "EMPLOYEE_APPROVER", timeOffOfficerId: null, isActive: true, displayOrder: 20 },
  { code: "UNPAID", label: "Nghỉ không hưởng lương", description: "Nghỉ việc riêng và không ghi nhận ngày công.", deductAnnualLeave: false, workCredit: 0, requiresApproval: true, approvalMode: "EMPLOYEE_APPROVER", timeOffOfficerId: null, isActive: true, displayOrder: 30 },
  { code: "MATERNITY", label: "Nghỉ thai sản", description: "Theo dõi riêng trên bảng công, không trừ quỹ phép năm.", deductAnnualLeave: false, workCredit: 0, requiresApproval: true, approvalMode: "EMPLOYEE_APPROVER", timeOffOfficerId: null, isActive: true, displayOrder: 40 },
  { code: "WFH", label: "Làm việc từ xa (WFH)", description: "Cho phép làm việc ngoài văn phòng; chỉ ghi nhận công khi có đủ check-in và check-out.", deductAnnualLeave: false, workCredit: 1, requiresApproval: true, approvalMode: "EMPLOYEE_APPROVER", timeOffOfficerId: null, isActive: true, displayOrder: 50 },
  { code: "OTHER", label: "Nghỉ khác", description: "Loại nghỉ khác theo chính sách nội bộ.", deductAnnualLeave: false, workCredit: 0, requiresApproval: true, approvalMode: "EMPLOYEE_APPROVER", timeOffOfficerId: null, isActive: true, displayOrder: 60 },
];

export function getDefaultLeaveType(code: string): LeaveTypeDefinition {
  return DEFAULT_LEAVE_TYPES.find((item) => item.code === code) ?? {
    code,
    label: code,
    description: null,
    deductAnnualLeave: false,
    workCredit: 0,
    requiresApproval: true,
    approvalMode: "EMPLOYEE_APPROVER",
    timeOffOfficerId: null,
    isActive: true,
    displayOrder: 999,
  };
}
