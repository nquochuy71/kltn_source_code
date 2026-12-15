import { PrismaClient } from "@prisma/client";
import { seedAccountingServices } from "./seed-accounting-services";
import { seedCustomersAndLeads } from "./seed-customers";
import { prepareSeedPasswords, seedEmployeeIds, seedEmployees } from "./seed-employees";
import { standardizeAllSops } from "./seed-standard-sop";
import { seedNovemberDecemberAttendance, seedOctoberAttendance, seedTimekeepingSetting } from "./seed-timekeeping";

const prisma = new PrismaClient();
const seedKey = "seed.initial_demo_2026";
const attendanceExtensionKey = "seed.demo_attendance_2026_11_12";

async function main() {
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(813040)) AS seed_lock`;
    const initialized = await tx.systemSetting.findUnique({ where: { key: seedKey } });
    if (await tx.systemSetting.findUnique({ where: { key: attendanceExtensionKey } })) return null;

    if (!initialized) {
      const [users, customers, leads] = await Promise.all([tx.user.count(), tx.customer.count(), tx.lead.count()]);
      if (users || customers || leads) {
        throw new Error("Database đã có người dùng, hồ sơ khách hàng hoặc lead. Hãy dùng database mới đã chạy migrations để khởi tạo bộ dữ liệu mẫu.");
      }

      await seedEmployees(tx, await prepareSeedPasswords());
      if (!await tx.companyProfile.findFirst({ select: { id: true } })) {
        await tx.companyProfile.create({ data: {
          name: "CÔNG TY TNHH DỊCH VỤ KẾ TOÁN THUẾ KLTN",
          slogan: "Đồng hành cùng doanh nghiệp và hộ kinh doanh",
          address: "123 Nguyễn Trãi, Hà Nội",
          email: "lien-he@kltn.example",
          legalRep: "Nguyễn Văn An",
          legalRepTitle: "Tổng Giám đốc",
        } });
      }

      await standardizeAllSops(tx);
      await seedAccountingServices(tx);
      await seedCustomersAndLeads(tx, seedEmployeeIds);
      await tx.systemSetting.create({ data: { key: seedKey, value: JSON.stringify({ attendanceMonth: "2026-10" }) } });
      await tx.auditLog.create({ data: {
        userId: seedEmployeeIds.ceo, action: "system.seed_initial_data", entityType: "System", entityId: seedKey,
        detail: "Khởi tạo tổ chức, danh mục và dữ liệu nghiệp vụ mẫu cho lần triển khai đầu tiên.",
      } });
    }

    const settings = await seedTimekeepingSetting(tx, initialized ? undefined : seedEmployeeIds.ceo);
    const october = initialized ? [] : [await seedOctoberAttendance(tx, seedEmployeeIds, settings)];
    const additionalAttendance = await seedNovemberDecemberAttendance(tx, seedEmployeeIds, settings);
    await tx.systemSetting.create({ data: {
      key: attendanceExtensionKey, value: JSON.stringify({ startDate: "2026-11-01", endDate: "2026-12-13" }),
    } });
    return { initialized: Boolean(initialized), attendance: [...october, ...additionalAttendance] };
  }, { maxWait: 10_000, timeout: 60_000 });

  if (!result) {
    console.log("Bộ dữ liệu mẫu đã được khởi tạo.");
    return;
  }
  if (!result.initialized) console.log("Đã khởi tạo 10 nhân sự, 30 lead, 30 khách hàng, 15 hợp đồng và 15 chứng từ.");
  for (const { month, workingDays, logs, leaveRequests } of result.attendance) {
    console.log(`Kỳ ${month}: ${workingDays} ngày làm việc, thêm ${logs} bản ghi chấm công và ${leaveRequests} đơn.`);
  }
}

main()
  .catch((error) => { console.error("Seed thất bại:", error); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
