// Standard Mobile API Contract
export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  message?: string;
  error?: {
    code: string;
    message: string;
  };
}

export interface PaginatedData<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  role: string;
  department?: string;
  position?: string;
  employeeCode?: string;
  avatarUrl?: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export type AiProviderName = 'OLLAMA' | 'GROQ' | 'OPENROUTER' | 'GEMINI' | 'OPENAI';
export interface AiProviderOption { provider: AiProviderName; name: string; shortName: string; model: string; kind: 'local' | 'cloud'; badge: string; recommendation: string }
export interface AiProviders { defaultProvider: AiProviderName | null; providers: AiProviderOption[] }
export interface AiConversationSummary { id: string; title: string; updatedAt: string; messageCount: number; lastMessage: string | null }
export interface AiArtifact { id: string; name: string; format: 'xlsx' | 'pdf' | 'docx'; size: number }
export interface AiSource { title: string; kind: 'erp_data' | 'knowledge'; reference?: string; documentId?: string; pageNumber?: number }
export interface AiChart { type: 'bar'; title: string; resource: string; sourceMessageId: string; points: { label: string; value: number }[] }
export interface AiMessage {
  id: string; role: 'user' | 'assistant'; content: string; createdAt: string; domain?: string | null;
  sources: AiSource[]; artifacts: AiArtifact[]; links: { label: string; href: string }[]; charts: AiChart[];
}
export interface AiConversation { id: string; title: string; messages: AiMessage[] }
export interface AiAnswer extends Omit<AiMessage, 'id' | 'role' | 'createdAt'> { requestId: string; conversationId: string | null; status: 'answered' | 'rejected' | 'foundation' }

export interface PersonalProfile {
  id: string;
  name: string;
  email: string;
  role: string;
  departmentName: string;
  positionName: string;
  supervisorName: string;
  leaveApproverName: string;
  code: string;
  contractType: string;
  employmentType: string;
  hireDate: string;
  birthday: string;
  phone: string;
  address: string;
  annualLeave: number;
  leaveUsed: number;
  leaveRemaining: number;
  leaveYear: number | null;
  avatarUrl: string | null;
}

export interface EmployeeDirectoryItem {
  id: string;
  name: string;
  email: string;
  code: string;
  departmentName: string;
  positionName: string;
}

export interface EmployeePublicProfile extends EmployeeDirectoryItem {
  role: string;
  supervisorName: string;
  contractType: string;
  employmentType: string;
  hireDate: string;
  phone: string;
  avatarUrl: string | null;
}

export interface LookupAccess { customers: boolean; contracts: boolean }

export interface LookupCustomer {
  id: string; name: string; fileCode: string | null; taxCode: string | null; serviceStatus: string;
  customerType: string; assignee: { name: string } | null; primaryContact: LookupContact | null;
}
export type LookupCustomerStatus = 'ACTIVE' | 'ONBOARDING' | 'PAUSED' | 'ENDED';
export type LookupContact = { id: string; name: string | null; title: string | null; phone: string | null; email: string | null; isPrimary: boolean };
export type LookupAttachment = { id: string; originalName: string; contentType: string | null; size: number | null; createdAt: string };

export interface LookupContract {
  id: string; customerId: string; contractCode: string | null; status: string | null;
  contractType: string; docType: string; serviceType: string | null; signedAt: string | null;
  serviceStartAt: string | null; serviceEndAt: string | null;
  customer: { id: string; name: string; fileCode: string | null };
  documentStart: string | null; documentEnd: string | null; daysRemaining: number | null; isExpiringSoon: boolean;
  recurringNetFee?: string | null; value?: string | null; billingCycle?: string | null;
}
export interface LookupContractDetail extends LookupContract {
  customer: LookupContract['customer'] & { taxCode: string | null; legalRepName: string | null };
  customerRep: string | null; canExport: boolean; vatPercent: number | null; discountPercent: number | null;
  netFee: string | null; note: string | null; paymentTerms: string | null; accumulateToParent: boolean;
  addendumContent: string | null;
  parent: { id: string; contractCode: string | null } | null;
  appendices: { id: string; contractCode: string | null; status: string | null; accumulateToParent: boolean; signedAt: string | null }[];
  items: { id: string; name: string; unit: string | null; period: string | null; unitPrice: string; oldUnitPrice: string | null; amount: string; applicablePeriod: string | null }[];
  attachments: (LookupAttachment & { resemblesSigned: boolean })[];
}

export interface LookupCustomerDetail extends LookupCustomer {
  address: string | null; customerType: string;
  assignee: { name: string } | null; manager: { name: string } | null;
  contracts: LookupContract[]; canViewContracts: boolean;
  legalRepName: string | null; legalRepTitle: string | null; establishedAt: string | null; businessField: string | null;
  taxAgent: string | null; vatMethod: string | null; taxPeriod: string | null; firstTaxPeriod: string | null;
  accountingSoft: string | null; invoiceSoft: string | null; hasPayrollBhxh: boolean;
  executor: { name: string } | null; contacts: LookupContact[];
  services: { id: string; billingCycle: string; status: string; note: string | null; serviceCatalog: { name: string } }[];
  attachments: LookupAttachment[];
}

export interface ProfileContactInput {
  phone: string;
  birthday: string;
  address: string;
}

export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN' | 'CANCEL_REQUESTED' | 'CANCELLED';
export type LeaveChangeAction = 'WITHDRAW' | 'REQUEST_CANCEL' | 'APPROVE_CANCEL' | 'REJECT_CANCEL';
export type LeaveFilter = 'ALL' | LeaveStatus;
export type LeavePeriod = 'FULL_DAY' | 'MORNING' | 'AFTERNOON';
export type ConfigurableLeaveApprovalMode = 'NO_VALIDATION' | 'EMPLOYEE_APPROVER' | 'TIME_OFF_OFFICER';
// Historical request snapshots can still use two approval steps.
export type LeaveApprovalMode = ConfigurableLeaveApprovalMode | 'BOTH';
export interface LeaveAttachment { id: string; originalName: string; contentType: string; size: number }
export interface LeaveRequestItem {
  id: string; userId: string; leaveType: string; leaveTypeLabel: string; workCredit: number;
  startDate: string; endDate: string; totalDays: number; reason: string; status: LeaveStatus;
  period: LeavePeriod; attachments: LeaveAttachment[];
  approverId: string | null; approverName: string | null; approvedAt: string | null; rejectReason: string | null;
  assignedApproverId: string | null; assignedApproverName: string | null;
  escalatedApproverId?: string | null; escalatedApproverName?: string | null; escalatedAt?: string | null;
  approvalMode: LeaveApprovalMode | null; firstApprovedAt: string | null; firstApprovedById: string | null;
  firstApprovedByName?: string | null;
  cancellationReason: string | null; cancellationRejectReason: string | null; cancelledAt: string | null;
  yearCharges: { year: number; days: number }[];
  userName: string; userEmail: string; userCode: string; departmentName: string; positionName: string;
  annualLeave: number; leaveUsed: number; createdAt: string;
}
export interface LeaveTypeOption {
  code: string; label: string; description: string | null; deductAnnualLeave: boolean;
  workCredit: number; requiresApproval: boolean; isActive: boolean; displayOrder: number;
  approvalMode: ConfigurableLeaveApprovalMode; timeOffOfficerId: string | null; timeOffOfficerName?: string | null;
  escalationAfterHours?: number;
}
export interface LeaveList {
  requests: LeaveRequestItem[];
  counts: { total: number; pending: number; approved: number; rejected: number; withdrawn: number; cancel_requested: number; cancelled: number };
  pagination: { page: number; limit: number; totalItems: number; hasMore: boolean };
}
export interface MyLeaveList extends LeaveList {
  typeBalances: LeaveTypeBalance[];
  balance: LeaveAnnualBalance;
  balances: LeaveAnnualBalance[];
  reviewer: { id: string; name: string } | null;
  canApprove: boolean; leaveTypes: LeaveTypeOption[]; approvalPending: number; draftCount: number; pendingDays: number;
  approvalCounts: LeaveList['counts'];
  departments: { id: string; name: string }[];
}
export interface LeaveTypeBalance {
  code: string; label: string; allocated: number; used: number; pending: number; openingUsed: number; remaining: number; available: number;
}
export interface LeaveAllocationPage {
  // Former allocation methods can still occur in read-only historical records.
  items: { id: string; name: string; leaveTypeLabel: string; type: 'REGULAR' | 'ACCRUAL'; status: 'PENDING' | 'APPROVED' | 'REFUSED';
    days: number; startDate: string; endDate: string | null; note: string | null; refusalReason: string | null; legacy: boolean }[];
  pagination: { page: number; totalItems: number; totalPages: number };
}
export interface LeaveAnnualBalance {
  year: number; annualLeave: number; leaveUsed: number; pendingDays: number; remaining: number; available: number;
  allocated: number; carried: number; adjustment: number; transferredOut: number; openingUsed: number; revision: number;
}
export interface LeaveApprovalList extends LeaveList { scope: 'ORGANIZATION' | 'SUBORDINATES' }
export interface LeaveRequestDetail {
  request: LeaveRequestItem; updatedAt: string; canApprove: boolean; canReviewCancellation: boolean;
  canWithdraw: boolean; canRequestCancellation: boolean;
}
export interface LeaveCreateInput { leaveType: string; startDate: string; endDate: string; reason: string; period: LeavePeriod; draftId?: string; draftRevision?: number }
export interface LeavePreview { totalDays: number; submissionError: string | null }
export interface LeaveDraftInput { leaveType: string | null; startDate: string | null; endDate: string | null; reason: string; period: LeavePeriod; revision: number }
export interface LeaveDraft {
  id: string; leaveTypeCode: string | null; startDate: string | null; endDate: string | null; reason: string;
  period: LeavePeriod; revision: number; submittedRequestId: string | null; updatedAt: string; attachments: LeaveAttachment[];
}
export interface LeaveDraftList { drafts: LeaveDraft[]; pagination: LeaveList['pagination'] }

export interface ProfilePasswordInput {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export interface TaskItem {
  id: string;
  title: string;
  type?: string | null;
  period?: string | null;
  status: 'TODO' | 'IN_PROGRESS' | 'WAITING_DOCS' | 'REVIEW' | 'STUCK' | 'DONE' | 'SUBMITTED' | 'DELIVERED' | 'CANCELLED';
  customer?: {
    id: string;
    name: string;
    taxCode?: string | null;
    fileCode?: string | null;
  } | null;
  dueAt?: string | null;
  checklistCount?: {
    total: number;
    done: number;
  };
}

export type WorkSection = 'mine' | 'board' | 'review' | 'stuck' | 'manager';

export type WorkAccess = Record<WorkSection, boolean>;

export interface WorkNavigation {
  access: WorkAccess;
  counts: Partial<Record<WorkSection, number | null>>;
  customers?: { id: string; name: string }[];
}

export interface WorkTask {
  id: string;
  title: string;
  status: TaskItem['status'];
  serverNow?: string;
  startedAt?: string | null;
  pausedAt?: string | null;
  waitStartedAt?: string | null;
  pausedSeconds?: number;
  period?: string | null;
  customerName?: string | null;
  categoryName?: string | null;
  assigneeName?: string | null;
  reviewerName?: string | null;
  dueAt?: string | null;
  completedAt?: string | null;
  submittedByMe?: boolean;
  canReview?: boolean;
  checklistCount?: { total: number; done: number };
  stepProgress?: { total: number; done: number };
  requiresReview?: boolean;
  isLocked?: boolean;
  stuckNote?: string | null;
  stuckLevel?: string | null;
  stuckAt?: string | null;
  canResolve?: boolean;
  canEscalate?: boolean;
}

export interface WorkTaskPage extends PaginatedData<WorkTask> {
  weekSummary?: { total: number; done: number; dueToday: number; review: number };
}

export interface WorkManagerData {
  period: string;
  totalParents: number;
  categoryStats: {
    categoryId: string; categoryName: string; categoryCode: string; totalSubs: number;
    doneSubs: number; doingSubs: number; waitingSubs: number; stuckSubs: number;
    reviewSubs: number; progressPercent: number;
  }[];
  userStats: {
    userId: string; userName: string; totalTasks: number; doneTasks: number;
    doingTasks: number; waitingTasks: number; stuckTasks: number; reviewTasks: number;
  }[];
}

export interface TaskDetail extends TaskItem {
  steps?: { id: string; title: string; status: TaskItem['status']; isLocked: boolean; isGate: boolean; requiresReview: boolean; phase: number | null; blockedByGate?: string; complete?: boolean; executorName?: string | null }[];
  isParentJob?: boolean; parentTaskId?: string | null; requiresReview?: boolean; canReassign?: boolean; canComment?: boolean;
  serverNow?: string; startedAt?: string | null; waitStartedAt?: string | null; pausedSeconds?: number;
  autoPaused?: boolean; hoursCapped?: boolean; actualHours?: number | null; benchmarkHours?: number | null;
  managerName?: string | null; assigneeName?: string | null; executorName?: string | null; revertReason?: string | null;
  activity?: { id: string; taskId: string; title: string; actorName: string; createdAt: string; detail: string | null; files?: { id: string; title: string; attachmentId: string | null; url?: string | null }[] }[];
  canSubmitQc?: boolean;
  canApproveQc?: boolean;
  pausedAt?: string | null;
  waitNote?: string | null;
  canPause?: boolean;
  canResume?: boolean;
  canWaitForDocs?: boolean;
  canReceiveDocs?: boolean;
  note?: string | null;
  stuckNote?: string | null;
  stuckAt?: string | null;
  canStart?: boolean;
  canComplete?: boolean;
  canReportStuck?: boolean;
  canEditChecklist?: boolean;
  isLocked?: boolean;
  checklist: TaskChecklistItemData[];
}
export interface TaskDocument {
  id: string; type: 'FILE' | 'LINK'; title: string; url: string | null; attachmentId: string | null;
  originalName: string | null; size: number | null; isLocked: boolean; isFinal: boolean;
}
export interface TaskDossier {
  canManage: boolean; canSubmit: boolean; items: TaskDocument[]; maxBytes: number;
  history: { id: string; at: string; by: string; recipient: string | null; note: string | null; invalidatedAt: string | null }[];
}
export interface TaskCommentItem { id: string; body: string; createdAt: string; user: { id: string; name: string } | null }
export interface TaskQcSnapshot {
  submissionId: string; submittedAt: string; submittedBy: string; valid: boolean; note: string | null;
  items: { id: string; type: 'FILE' | 'LINK'; title: string; url: string | null; valid: boolean; attachment: { id: string; originalName: string } | null }[];
}

export interface TaskChecklistItemData {
  id: string;
  title: string;
  isRequired: boolean;
  done: boolean;
  order: number;
}

export interface AttendanceToday {
  date: string;
  serverNow: string;
  attendanceEnabled: boolean;
  nextAction: 'checkin' | 'checkout' | null;
  unavailableReason: string | null;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  checkInLocationName: string | null;
  checkOutLocationName: string | null;
  isLate: boolean;
  isEarlyLeave: boolean;
  isFlaggedLocation: boolean;
  /** Added by the server; optional while older backends are being updated. */
  approvedWfhPeriods?: LeavePeriod[];
  requiresLocationReview?: boolean;
  status: string;
  workHours: number;
  calendarDay: { isWorkingDay: boolean; label: string | null };
  policy: {
    standardCheckIn: string; standardCheckOut: string; lateThreshold: string;
    maxWorkHoursPerDay: number; requiresSelfie: boolean; requiresGps: boolean; officeName: string;
  } | null;
}

export interface CheckInPayload {
  date: string;
  lat: number;
  lng: number;
  locationName?: string;
  photoUrl?: string;
  note?: string;
}

export type AttendanceDayStatus = 'ON_TIME' | 'LATE' | 'NEEDS_REVIEW' | 'REJECTED' | 'WFH_APPROVED' |
  'PAID_LEAVE' | 'OTHER_LEAVE' | 'DAY_OFF' | 'ABSENT' | 'NOT_CHECKED_IN' | 'NOT_DUE';

export interface AttendanceDay {
  date: string;
  status: AttendanceDayStatus;
  statusDetail: string | null;
  dayOffKind: 'WEEKLY' | 'HOLIDAY' | 'COMPANY_OFF' | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  isEarlyLeave: boolean;
  totalHours: number;
  creditedDays: number;
}

export interface AttendanceHistory {
  month: string;
  summary: {
    scheduledDays: number; elapsedScheduledDays: number; presentDays: number; remoteDays: number;
    paidLeaveDays: number; otherLeaveDays: number; absentDays: number; creditedDays: number;
    calendarCreditDays?: number; missingDays?: number;
    lateCount: number; earlyLeaveCount: number; totalHours: number;
  };
  days: AttendanceDay[];
}

export interface NotificationItem {
  id: string;
  title: string;
  body?: string | null;
  link?: string | null;
  type: string;
  read: boolean;
  readAt: string | null;
  entityType: string | null;
  entityId: string | null;
  createdAt: string;
  leaveRequest?: LeaveRequestDetail | null;
}

export type NotificationFilter = 'all' | 'unread';
export type NotificationCategory = 'all' | 'attendance' | 'leave' | 'tasks';

export interface NotificationPage extends PaginatedData<NotificationItem> {
  unreadCount: number;
  pagination: PaginatedData<NotificationItem>['pagination'] & { hasMore: boolean; nextCursor: string | null };
}

export interface NotificationReadResult { item: NotificationItem; unreadCount: number }
export interface NotificationsReadAllResult { updatedCount: number; unreadCount: number }
export interface NotificationPreference {
  category: 'tasks' | 'crm' | 'finance' | 'hr' | 'system';
  inApp: true;
  webPush: boolean;
  mobilePush: boolean;
  email: false;
}

export interface ChatUser {
  id: string; name: string; email: string;
  employeeCode: string | null; department: string | null; position: string | null;
}
export interface ChatMessage {
  id: string; conversationId: string; senderId: string | null;
  type: 'TEXT' | 'MEET_INVITE' | 'SYSTEM'; content: string;
  createdAt: string; updatedAt: string; isMine: boolean;
  sender: { id: string; name: string } | null;
  attachments: { id: string; originalName: string; contentType: string; size: number }[];
}
export interface ChatConversation {
  id: string; participant: ChatUser | null; lastMessage: ChatMessage | null;
  lastMessageAt: string | null; createdAt: string;
}
export interface ChatConversationPage { items: ChatConversation[]; nextPage: number | null }
export interface ChatUnreadState { unreadCount: number; conversations: { id: string; unreadCount: number }[] }
export interface ChatMessagePage { items: ChatMessage[]; nextCursor: string | null }
export interface ChatUploadLimits {
  maxFileSizeBytes: number; maxFiles: number; maxBatchTotalBytes: number;
  extensions: string[]; messageMaxLength: number;
}
export interface ChatConversationDetail extends ChatConversation { uploadLimits: ChatUploadLimits }
export interface ChatPickedFile { uri: string; name: string; mimeType?: string; size?: number; file?: File }
export interface ChatAttachmentData { name: string; contentType: string; base64: string }
export interface ChatConversationAttachment {
  id: string; originalName: string; contentType: string; size: number;
  messageId: string; createdAt: string; sender: { id: string; name: string } | null;
}
export interface ChatAttachmentPage {
  items: ChatConversationAttachment[]; nextCursor: string | null; totalItems: number;
  senders: { id: string; name: string }[];
}
export interface GoogleConnectionStatus { connected: boolean; googleEmail: string | null }
export type MobileLeadStatus = 'NEW' | 'QUALIFYING' | 'QUOTED' | 'WAITING_SIGN' | 'WON' | 'LOST';
export type LeadDraft = {
  companyName: string; customerType: 'DOANH_NGHIEP' | 'HO_KINH_DOANH'; contactPhone: string;
  taxCode?: string; legalRepName?: string; contactName?: string; contactEmail?: string;
  address?: string; taxAgent?: string; source?: string; note?: string; linkedCustomerId?: string;
};
export type LeadSummary = {
  id: string; title: string; companyName: string | null; customerType: LeadDraft['customerType']; taxCode: string | null;
  status: MobileLeadStatus; contactName: string | null; contactPhone: string | null; source: string | null; value: string;
};
export type LeadList = { items: LeadSummary[]; page: number; totalPages: number; canCreate: boolean };
export type LeadDetail = LeadSummary & {
  legalRepName: string | null; address: string | null; contactEmail: string | null; taxAgent: string | null; note: string | null;
  items: { id: string; serviceName: string; quantity: number; amount: string; billingType: string; applicablePeriod: string | null }[];
  notes: { id: string; text: string | null; author: string | null; createdAt: string }[];
  canNote: boolean; canQuote: boolean; hasQuote: boolean;
};
export type LeadTaxCheck = {
  hasOpenLead: boolean;
  customer: { id: string; name: string; fileCode: string | null; customerType: LeadDraft['customerType']; legalRepName: string | null;
    address: string | null; taxAgent: string | null; contacts: { name: string; phone: string | null; email: string | null }[] } | null;
};
export type LeadTaxLookup = { name: string; address: string; legalRep?: string; taxDepartment: string; status: string; warning?: string };
export type CalCategory = 'event' | 'task' | 'contract' | 'invoice' | 'leave' | 'holiday';
export type CalendarScopeOption = 'MINE' | 'DEPARTMENT' | 'COMPANY';
export type CalendarEventInput = {
  title: string;
  kind: 'EVENT' | 'REMINDER' | 'TODO';
  startDate: string;
  endDate: string | null;
  location: string;
  note: string;
  scope: 'PERSONAL' | 'DEPARTMENT' | 'COMPANY';
  departmentId: string | null;
  remindDaysBefore: number;
};
export type CalendarEventDetail = Omit<CalendarEventInput, 'location' | 'note'> & {
  id: string; location: string | null; note: string | null; revision: string;
  ownerName: string; departmentName: string | null; canEdit: boolean;
};
export type CalItem = {
  key: string; category: CalCategory; date: string; endDate: string | null;
  allDay: boolean; title: string; sub: string | null; link: string; eventId?: string;
  eventKind?: CalendarEventInput['kind']; leaveRequestId?: string; canEdit?: boolean; priority?: 'HIGH' | 'NORMAL' | 'LOW'; status?: string;
};
export type CalendarFeed = {
  items: CalItem[];
  allowedScopes: CalendarScopeOption[];
  departments: { id: string; name: string }[];
};
