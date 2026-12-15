import { prisma } from "../src/lib/db";

async function main() {
  const shouldApply = process.argv.includes("--apply");
  const users = await prisma.user.findMany({
    select: { id: true, role: true, userRoles: { select: { id: true, roleCode: true } } },
  });
  const redundantIds = users.flatMap((user) =>
    user.userRoles
      .filter((membership) => membership.roleCode === user.role)
      .map((membership) => membership.id),
  );

  if (!shouldApply) {
    console.info(`[DRY RUN] Tìm thấy ${redundantIds.length} liên kết UserRole trùng nhóm quyền chính.`);
    console.info("Chạy lại với --apply để xóa đúng các liên kết dư thừa này.");
    return;
  }

  const result = await prisma.userRole.deleteMany({ where: { id: { in: redundantIds } } });
  console.info(`Đã xóa ${result.count} liên kết UserRole trùng nhóm quyền chính.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
