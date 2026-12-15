import { PrismaClient, type LeaveDayPeriod, type LeaveType, type Prisma, type TimekeepingSetting } from "@prisma/client";
import { ValidationError } from "../src/lib/errors";
import { liveLeaveStatuses, planAllocatedLeave } from "../src/modules/hr/leave-allocation-ledger";
import { approvedLeaveStatuses, lockLeaveOwner, splitLeaveYears } from "../src/modules/hr/leave-balances";
import { DEFAULT_LEAVE_TYPES } from "../src/modules/hr/leave-type-defaults";
import { attendanceWorkHours } from "../src/modules/timekeeping/attendance-work-time";
import { getDatabaseWorkingDates } from "../src/modules/timekeeping/calendar-service";
import { leaveAttendanceFlags } from "../src/modules/timekeeping/leave-attendance";
import { DEFAULT_WORKING_DAYS } from "../src/modules/timekeeping/work-calendar";
import type { SeedEmployees } from "./seed-employees";
import { seedLeaveAllocations } from "./seed-leave-allocations";

export const DEFAULT_TIMEKEEPING_SETTING_ID = "cfg_timekeeping_default";
const attendanceMonth = "2026-10";

export async function seedTimekeepingSetting(tx: Prisma.TransactionClient, createdById?: string) {
  return tx.timekeepingSetting.upsert({
    where: { id: DEFAULT_TIMEKEEPING_SETTING_ID },
    update: {},
    create: {
      id: DEFAULT_TIMEKEEPING_SETTING_ID,
      effectiveDate: new Date("2026-01-01"),
      versionNote: "Lịch làm việc của văn phòng KLTN năm 2026",
      standardCheckIn: "08:00",
      standardCheckOut: "17:00",
      lateThreshold: "08:30",
      workingDays: [...DEFAULT_WORKING_DAYS],
      standardDaysCount: 26,
      maxWorkHoursPerDay: 8,
      rolesRequireSelfie: [],
      officeName: "Trụ sở chính KLTN",
      officeAddress: "123 Nguyễn Trãi, Hà Nội",
      officeLatitude: 20.998056,
      officeLongitude: 105.813056,
      officeRadiusMeters: 200,
      allowRemoteCheckIn: true,
      requireWfhApproval: true,
      autoGpsCheckIn: false,
      createdById,
    },
  });
}

type LeaveFixture = {
  employee: keyof SeedEmployees;
  type: LeaveType;
  day: number;
  endDay?: number;
  period?: LeaveDayPeriod;
  reason: string;
  rejection?: string;
  submittedOn?: string;
  pending?: boolean;
};

const octoberLeave: readonly LeaveFixture[] = [
  { employee: "senior", type: "ANNUAL", day: 5, endDay: 6, reason: "Về quê thăm gia đình, bàn giao hồ sơ quý III cho trưởng phòng." },
  { employee: "salesOne", type: "WFH", day: 7, reason: "Họp trực tuyến và cập nhật hồ sơ khách hàng trong ngày." },
  { employee: "hr", type: "ANNUAL", day: 9, reason: "Giải quyết việc gia đình, đã cập nhật lịch phỏng vấn cho tuần sau." },
  { employee: "salesTwo", type: "UNPAID", day: 12, reason: "Giải quyết hồ sơ cá nhân, đồng nghiệp đã tiếp nhận lịch tư vấn." },
  { employee: "accountantOne", type: "ANNUAL", day: 13, period: "MORNING", reason: "Hẹn khám định kỳ buổi sáng." },
  { employee: "finance", type: "WFH", day: 14, reason: "Đối soát sổ thu tiền và chuẩn bị báo cáo dòng tiền từ xa." },
  { employee: "accountantTwo", type: "ANNUAL", day: 15, period: "AFTERNOON", reason: "Tham dự cuộc hẹn gia đình buổi chiều." },
  { employee: "salesManager", type: "ANNUAL", day: 16, reason: "Nghỉ việc riêng, đã sắp xếp lịch duyệt báo giá trước ngày nghỉ." },
  { employee: "accountantOne", type: "WFH", day: 20, reason: "Đối chiếu chứng từ số và hoàn thiện báo cáo quý trên hệ thống." },
  { employee: "salesTwo", type: "WFH", day: 23, reason: "Xin làm việc từ xa để tổng hợp hồ sơ khách hàng.",
    rejection: "Có lịch tiếp đoàn khách tại văn phòng đã được xác nhận trước." },
  { employee: "accountantTwo", type: "SICK", day: 28, reason: "Nghỉ theo dõi sức khỏe sau buổi khám." },
  { employee: "accountingManager", type: "WFH", day: 29, reason: "Rà soát hồ sơ kê khai và họp trực tuyến với nhóm thực hiện." },
  { employee: "salesOne", type: "ANNUAL", day: 30, reason: "Nghỉ phép đã lên lịch, các cuộc gọi mới chuyển cho đồng nghiệp." },
];

const novemberLeave: readonly LeaveFixture[] = [
  { employee: "accountingManager", type: "WFH", day: 3, reason: "Soát hồ sơ kỳ tháng 10 và họp tiến độ trực tuyến với nhóm kế toán." },
  { employee: "accountantOne", type: "ANNUAL", day: 5, period: "MORNING", reason: "Đưa con đi khám theo lịch, quay lại văn phòng sau giờ trưa." },
  { employee: "salesOne", type: "WFH", day: 6, reason: "Thuyết trình báo giá qua video và gửi biên bản xác nhận phạm vi dịch vụ." },
  { employee: "senior", type: "SICK", day: 9, endDay: 10, reason: "Nghỉ theo dõi sốt, đã bàn giao hồ sơ đến hạn cho trưởng phòng." },
  { employee: "finance", type: "ANNUAL", day: 11, period: "AFTERNOON", reason: "Có lịch hẹn việc gia đình, hoàn tất đối soát trước giờ nghỉ." },
  { employee: "salesTwo", type: "WFH", day: 12, reason: "Đề xuất làm từ xa để cập nhật hồ sơ báo giá.", rejection: "Cần có mặt để đón khách trong buổi khảo sát tại văn phòng." },
  { employee: "accountantTwo", type: "WFH", day: 13, reason: "Đối chiếu chứng từ điện tử với khách hàng ở tỉnh qua cuộc gọi trực tuyến." },
  { employee: "hr", type: "UNPAID", day: 16, reason: "Xin nghỉ không lương để giải quyết việc gia đình, đã chuyển lịch phỏng vấn." },
  { employee: "salesManager", type: "ANNUAL", day: 19, endDay: 20, reason: "Nghỉ phép đi việc gia đình, đã duyệt các báo giá cần gửi trong tuần." },
  { employee: "finance", type: "WFH", day: 21, reason: "Đối chiếu sao kê và cập nhật danh sách công nợ trên hệ thống." },
  { employee: "accountantOne", type: "WFH", day: 24, reason: "Làm việc từ xa để đối chiếu sổ phụ và hoàn thiện tập hồ sơ điện tử." },
  { employee: "salesTwo", type: "ANNUAL", day: 25, reason: "Xin nghỉ để giải quyết hồ sơ cá nhân.", rejection: "Trùng buổi bàn giao khách đã xác nhận, hai bên thống nhất đổi lịch nghỉ." },
  { employee: "accountantTwo", type: "SICK", day: 26, period: "AFTERNOON", reason: "Xin nghỉ buổi chiều để tái khám, chứng từ phát sinh đã được bàn giao." },
  { employee: "senior", type: "ANNUAL", day: 27, reason: "Nghỉ phép theo lịch gia đình, đã chuyển danh sách hồ sơ chờ duyệt cho trưởng phòng." },
  { employee: "hr", type: "WFH", day: 30, reason: "Phỏng vấn video và tổng hợp hồ sơ chấm công cuối tháng." },
];

const decemberLeave: readonly LeaveFixture[] = [
  { employee: "salesTwo", type: "WFH", day: 2, reason: "Gọi tư vấn khách hàng ngoài tỉnh và hoàn thiện báo giá trực tuyến." },
  { employee: "accountantOne", type: "ANNUAL", day: 3, reason: "Nghỉ phép theo lịch gia đình, đã bàn giao danh sách chứng từ cần bổ sung." },
  { employee: "hr", type: "SICK", day: 4, period: "MORNING", reason: "Nghỉ buổi sáng để khám sức khỏe, xử lý các lịch hẹn vào buổi chiều." },
  { employee: "senior", type: "WFH", day: 5, reason: "Rà soát hồ sơ quyết toán và trao đổi với nhóm qua cuộc gọi trực tuyến." },
  { employee: "finance", type: "WFH", day: 7, reason: "Xin đối soát sổ thu tiền từ xa.", rejection: "Có lịch kiểm kê và đối chiếu chứng từ gốc tại văn phòng." },
  { employee: "accountantTwo", type: "UNPAID", day: 8, reason: "Xin nghỉ không lương để làm thủ tục gia đình ngoài tỉnh." },
  { employee: "accountingManager", type: "WFH", day: 9, reason: "Họp rà soát công nợ và duyệt hồ sơ từ xa trên hệ thống." },
  { employee: "salesOne", type: "ANNUAL", day: 10, period: "AFTERNOON", reason: "Có lịch công chứng buổi chiều, đã dời cuộc gọi tư vấn sang buổi sáng." },
  { employee: "finance", type: "ANNUAL", day: 12, submittedOn: "2026-12-12", pending: true, reason: "Xin nghỉ chiều để xử lý việc gia đình, đang chờ người duyệt xác nhận.", period: "AFTERNOON" },
  { employee: "accountantTwo", type: "WFH", day: 12, submittedOn: "2026-12-12", pending: true, reason: "Đề xuất xử lý hồ sơ tại nhà trong buổi chiều, đang chờ xác nhận.", period: "AFTERNOON" },
];

const isoDay = (month: string, day: number) => `${month}-${String(day).padStart(2, "0")}`;
const vnTime = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`);
const dayOffset = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);

export async function seedOctoberAttendance(tx: Prisma.TransactionClient, employees: SeedEmployees, setting: TimekeepingSetting) {
  for (const type of DEFAULT_LEAVE_TYPES) {
    await tx.leaveTypeSetting.upsert({ where: { code: type.code }, update: {}, create: type });
  }
  await seedLeaveAllocations(tx, employees, 2026);
  await tx.workCalendarException.upsert({
    where: { date: "2026-10-24" }, update: {},
    create: {
      date: "2026-10-24", name: "Nghỉ nội bộ do bảo trì văn phòng", type: "COMPANY_OFF",
      isPaid: true, workCredit: 1, createdById: employees.hr,
    },
  });
  return seedAttendancePeriod(tx, employees, setting, attendanceMonth, 31, octoberLeave);
}

export async function seedNovemberDecemberAttendance(tx: Prisma.TransactionClient, employees: SeedEmployees, setting: TimekeepingSetting) {
  return [
    await seedAttendancePeriod(tx, employees, setting, "2026-11", 30, novemberLeave),
    await seedAttendancePeriod(tx, employees, setting, "2026-12", 13, decemberLeave),
  ];
}

async function seedAttendancePeriod(
  tx: Prisma.TransactionClient, employees: SeedEmployees, setting: TimekeepingSetting,
  month: string, lastDay: number, fixtures: readonly LeaveFixture[],
) {
  const start = isoDay(month, 1);
  const end = isoDay(month, lastDay);
  const workingDates = await getDatabaseWorkingDates(start, end, tx);
  const userIds = Object.values(employees);
  for (const userId of [...userIds].sort()) await lockLeaveOwner(tx, userId);
  const users = await tx.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, leaveApproverId: true },
  });
  const reviewers = new Map(users.map(({ id, leaveApproverId }) => [id, leaveApproverId]));
  const [existingLogs, existingLeaves] = await Promise.all([
    tx.timekeepingLog.findMany({
      where: { userId: { in: userIds }, date: { gte: start, lte: end } }, select: { userId: true, date: true },
    }),
    tx.leaveRequest.findMany({
      where: { userId: { in: userIds }, startDate: { lte: new Date(end) }, endDate: { gte: new Date(start) }, status: { in: [...liveLeaveStatuses] } },
      select: { userId: true, startDate: true, endDate: true, status: true, workingDates: true },
    }),
  ]);
  const existingLogKeys = new Set(existingLogs.map(({ userId, date }) => `${userId}:${date}`));
  const existingLeaveKeys = new Set<string>();
  for (const leave of existingLeaves) {
    if (!approvedLeaveStatuses.some(status => status === leave.status)) continue;
    const dates = leave.workingDates.length ? leave.workingDates : workingDates.filter(
      date => date >= leave.startDate.toISOString().slice(0, 10) && date <= leave.endDate.toISOString().slice(0, 10),
    );
    for (const date of dates) existingLeaveKeys.add(`${leave.userId}:${date}`);
  }

  const approvedByDate = new Map<string, { type: LeaveType; period: LeaveDayPeriod }>();
  const usedAnnualLeave = new Map<string, number>();
  let requestCount = 0;
  for (const fixture of fixtures) {
    const userId = employees[fixture.employee];
    const approverId = reviewers.get(userId);
    if (!approverId || approverId === userId) continue;
    const startDate = isoDay(month, fixture.day);
    const endDate = isoDay(month, fixture.endDay ?? fixture.day);
    const period = fixture.period ?? "FULL_DAY";
    const dates = workingDates.filter(date => date >= startDate && date <= endDate);
    if (!dates.length || dates.some(date => existingLogKeys.has(`${userId}:${date}`))) continue;
    if (existingLeaves.some(leave => leave.userId === userId && leave.startDate <= new Date(endDate) && leave.endDate >= new Date(startDate))) continue;
    const policy = await tx.leaveTypeSetting.findUnique({ where: { code: fixture.type } });
    if (!policy?.isActive || policy.approvalMode !== "EMPLOYEE_APPROVER") continue;
    const daysCount = period === "FULL_DAY" ? dates.length : 0.5;
    const status = fixture.pending ? "PENDING" : fixture.rejection ? "REJECTED" : "APPROVED";
    const createdAt = vnTime(fixture.submittedOn ?? dayOffset(startDate, -2), "09:00");
    const decidedAt = status === "PENDING" ? null : vnTime(dayOffset(startDate, -1), "14:00");
    let debits: Awaited<ReturnType<typeof planAllocatedLeave>> = [];
    if (policy.deductAnnualLeave && status !== "REJECTED") {
      try {
        debits = await planAllocatedLeave(tx, userId, policy.code, dates, daysCount);
      } catch (error) {
        if (error instanceof ValidationError) continue;
        throw error;
      }
    }
    const request = await tx.leaveRequest.create({ data: {
      userId, approverId: decidedAt ? approverId : null, assignedApproverId: approverId,
      leaveType: fixture.type, leaveTypeCode: fixture.type,
      startDate: new Date(startDate), endDate: new Date(endDate),
      daysCount, period, workingDates: dates, reason: fixture.reason,
      status, approvedAt: status === "APPROVED" ? decidedAt : null, rejectReason: fixture.rejection,
      policyLabel: policy.label, policyWorkCredit: policy.workCredit,
      policyDeductAnnualLeave: policy.deductAnnualLeave, balanceTypeCode: policy.deductAnnualLeave ? policy.code : null,
      approvalMode: "EMPLOYEE_APPROVER", escalationAfterHours: policy.escalationAfterHours,
      createdAt, updatedAt: decidedAt ?? createdAt,
      yearCharges: { create: policy.deductAnnualLeave ? splitLeaveYears(dates, daysCount) : [] },
      allocationDebits: debits.length ? { createMany: { data: debits } } : undefined,
    } });

    if (status === "APPROVED") {
      if (policy.deductAnnualLeave) {
        usedAnnualLeave.set(userId, (usedAnnualLeave.get(userId) ?? 0) + daysCount);
      }
      for (const date of dates) approvedByDate.set(`${userId}:${date}`, { type: fixture.type, period });
    }

    await tx.auditLog.createMany({ data: [
      { userId, action: "leave.request.create", entityType: "LeaveRequest", entityId: request.id, detail: fixture.reason, createdAt },
      ...(decidedAt ? [{ userId: approverId, action: `leave.request.${status.toLowerCase()}`, entityType: "LeaveRequest", entityId: request.id,
        detail: fixture.rejection ?? "Đơn đã được người duyệt xác nhận.", createdAt: decidedAt }] : []),
    ] });
    requestCount++;
  }
  for (const [userId, leaveUsed] of usedAnnualLeave) {
    await tx.employeeProfile.updateMany({ where: { userId }, data: { leaveUsed: { increment: leaveUsed } } });
  }

  const absenceDays: Record<string, string[]> = {
    [employees.salesTwo]: ["2026-10-27", "2026-11-18"],
    [employees.accountantTwo]: ["2026-11-23"],
    [employees.salesOne]: ["2026-12-11"],
    [employees.senior]: ["2026-12-05"], // WFH đã duyệt nhưng không chấm công.
  };
  const missingCheckoutDays: Record<string, string[]> = {
    [employees.accountantTwo]: ["2026-10-19"],
    [employees.finance]: ["2026-11-10"],
    [employees.hr]: ["2026-12-08"],
  };
  const logs: Prisma.TimekeepingLogCreateManyInput[] = [];
  for (const [employeeIndex, userId] of userIds.entries()) {
    if (!reviewers.has(userId)) continue;
    for (const [dayIndex, date] of workingDates.entries()) {
      const key = `${userId}:${date}`;
      if (existingLogKeys.has(key) || existingLeaveKeys.has(key)) continue;
      const leave = approvedByDate.get(key);
      const remote = leave?.type === "WFH";
      if (leave?.period === "FULL_DAY" && !remote) continue;
      if (absenceDays[userId]?.includes(date)) continue;

      const morningOff = leave?.period === "MORNING";
      const afternoonOff = leave?.period === "AFTERNOON";
      const normalTimes = ["07:55", "07:59", "08:04", "08:10", "08:16"];
      const arrivingLate = !leave && (dayIndex + 3 * employeeIndex) % 13 === 8;
      const leavingEarly = !leave && (dayIndex + 5 * employeeIndex) % 41 === 15;
      const forgotCheckout = missingCheckoutDays[userId]?.includes(date);
      const checkInTime = vnTime(date, morningOff ? setting.lunchBreakEnd :
        remote ? setting.standardCheckIn : arrivingLate ? "08:42" : normalTimes[(dayIndex + employeeIndex) % normalTimes.length]);
      const checkOutTime = forgotCheckout ? null : vnTime(date, afternoonOff ? setting.lunchBreakStart : leavingEarly ? "16:20" : setting.standardCheckOut);
      const leaveData = leave ? [{ leaveType: leave.type, leaveTypeCode: leave.type, period: leave.period, workingDates: [date] }] : [];
      const flags = leaveAttendanceFlags(setting, leaveData, date, checkInTime, checkOutTime);
      const location = remote ? "Ngoài văn phòng — làm việc từ xa" : setting.officeName;
      logs.push({
        userId, date, checkInTime, checkOutTime, ...flags,
        checkInLocationName: location,
        checkOutLocationName: checkOutTime ? location : null,
        checkInLat: remote ? null : setting.officeLatitude,
        checkInLng: remote ? null : setting.officeLongitude,
        checkOutLat: remote || !checkOutTime ? null : setting.officeLatitude,
        checkOutLng: remote || !checkOutTime ? null : setting.officeLongitude,
        isFlaggedLocation: remote,
        status: remote ? "FLAGGED" : flags.isLate ? "LATE" : "NORMAL",
        workHours: checkOutTime ? attendanceWorkHours(date, checkInTime, checkOutTime, setting) : 0,
        note: forgotCheckout ? "Thiếu giờ ra, chờ xác nhận chấm công." : leavingEarly ? "Rời văn phòng sớm, chờ quản lý xác nhận." : null,
        createdAt: checkInTime, updatedAt: checkOutTime ?? checkInTime,
      });
    }
  }
  const { count } = await tx.timekeepingLog.createMany({ data: logs, skipDuplicates: true });
  return { month, workingDays: workingDates.length, logs: count, leaveRequests: requestCount };
}

if (require.main === module) {
  const prisma = new PrismaClient();
  seedTimekeepingSetting(prisma)
    .catch((error) => { console.error(error); process.exitCode = 1; })
    .finally(() => prisma.$disconnect());
}
