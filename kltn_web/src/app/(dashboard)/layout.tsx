import { getActor } from "@/lib/actor";
import { auth, signOut } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppShell } from "@/components/shell/AppShell";
import { DashboardQuerySession } from "@/components/shell/DashboardQuerySession";
import { LeaveListSession } from "@/modules/hr/components/LeaveListSession";
import { MeetingMinutesProvider } from "@/modules/chat/components/MeetingMinutesProvider";
import { AiConversationSessionProvider } from "@/modules/ai/components/AiConversationSessionProvider";
import type { Role } from "@prisma/client";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { getMenuConfigData } from "@/modules/settings/menu-actions";
import { getUserRoles, getUserEffectivePermissions } from "@/lib/rbac";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Ma trận ánh xạ Route -> Permission Key tương ứng
const ROUTE_PERMISSIONS: { prefix: string; anyOf: string[] }[] = [
  { prefix: "/sales", anyOf: ["sales.view"] },
  { prefix: "/customers", anyOf: ["crm.view"] },
  { prefix: "/contracts", anyOf: ["contracts.view"] },
  { prefix: "/work", anyOf: ["tasks.view"] },
  { prefix: "/tasks", anyOf: ["tasks.view"] },
  { prefix: "/finance", anyOf: ["finance.view"] },
  { prefix: "/nghi-phep/lich-lam-viec", anyOf: ["hr.configure"] },
  { prefix: "/nghi-phep/cau-hinh", anyOf: ["hr.configure"] },
  { prefix: "/hr/nghi-phep/phe-duyet", anyOf: ["hr.leave.approve"] },
  { prefix: "/hr/nghi-phep", anyOf: [] },
  { prefix: "/hr/bang-cong-cua-toi", anyOf: [] },
  { prefix: "/hr", anyOf: ["hr.view"] },
  { prefix: "/assistant/settings", anyOf: ["ai.configure"] },
  { prefix: "/assistant/knowledge", anyOf: ["ai.configure"] },
  { prefix: "/assistant", anyOf: ["ai.chat"] },
  { prefix: "/dashboards", anyOf: [] },
  {
    prefix: "/admin",
    anyOf: ["admin.audit.view", "admin.view", "admin.permissions", "settings.roles", "settings.menu", "hr.view"],
  },
  { prefix: "/settings/roles", anyOf: ["settings.roles"] },
  { prefix: "/settings/notifications", anyOf: [] },
  { prefix: "/settings/menu", anyOf: ["settings.menu"] },
  { prefix: "/settings/services", anyOf: ["services.manage"] },
  { prefix: "/settings/sop", anyOf: ["tasks.configure"] },
  { prefix: "/settings/org", anyOf: ["hr.configure"] },
  { prefix: "/settings/timekeeping", anyOf: ["hr.configure"] },
  { prefix: "/settings", anyOf: ["settings.view"] },
];

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  const userId = session.user.id;
  let dbUser = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      departmentId: true,
      employeeProfile: { select: { avatarKey: true, updatedAt: true } },
    },
  });

  // Nếu không tìm thấy theo id (thường do vừa reset DB khiến id CUID thay đổi),
  // tự động tìm lại theo email để duy trì phiên làm việc liên tục
  if (!dbUser && session.user.email) {
    dbUser = await prisma.user.findUnique({
      where: { email: session.user.email.toLowerCase() },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        departmentId: true,
        employeeProfile: { select: { avatarKey: true, updatedAt: true } },
      },
    });
  }

  if (!dbUser) {
    redirect("/login?error=session_invalid");
  }

  const { menuConfig } = await getMenuConfigData();

  // Giải phóng toàn bộ vai trò (Multi-Role) và tính toán Quyền Hiệu Lực (bao gồm cả Direct Overrides)
  const userRoles = await getUserRoles(dbUser.id, dbUser.role);
  const effectivePermissions = await getUserEffectivePermissions(dbUser.id, dbUser.role);

  const { getCompanyProfileAction } = await import("@/modules/settings/org-actions");
  const companyProfile = await getCompanyProfileAction();

  // 🛡️ BẢO VỆ ROUTE TOÀN DIỆN CẤP SERVER:
  const headersList = await headers();
  const pathname = headersList.get("x-pathname") || "/";

  if (!userRoles.includes("CEO")) {
    const routeRule = ROUTE_PERMISSIONS.find(
      (r) => pathname === r.prefix || pathname.startsWith(r.prefix + "/")
    );
    if (
      routeRule?.anyOf.length &&
      !routeRule.anyOf.some((permission) => effectivePermissions.includes(permission))
    ) {
      redirect("/");
    }
  }

  async function signOutAction(data: FormData) {
    "use server";
    const endpoint = data.get("webPushEndpoint");
    if (typeof endpoint === "string" && endpoint.length <= 2048) {
      try {
        const actor = await getActor();
        if (actor) await prisma.webPushSubscription.deleteMany({ where: { userId: actor.userId, endpoint } });
      } catch (error) { console.error("Không thể gỡ liên kết Web Push khi đăng xuất.", error); }
    }
    await signOut({ redirectTo: "/login" });
  }

  const permissionScope = JSON.stringify([dbUser.id, dbUser.role, dbUser.departmentId, [...userRoles].sort(), [...effectivePermissions].sort()]);

  return (
    <MeetingMinutesProvider key={dbUser.id}>
      <AiConversationSessionProvider key={permissionScope}>
        <AppShell
          user={{
            id: dbUser.id,
            name: dbUser.name,
            email: dbUser.email,
            role: dbUser.role as Role,
            roles: userRoles,
            effectivePermissions,
            avatarUrl: dbUser.employeeProfile?.avatarKey
              ? `/api/users/${encodeURIComponent(dbUser.id)}/avatar?v=${dbUser.employeeProfile.updatedAt.getTime()}`
              : null,
          }}
          menuConfig={menuConfig}
          signOutAction={signOutAction}
          companyProfile={companyProfile}
        >
          <DashboardQuerySession>
            <LeaveListSession>{children}</LeaveListSession>
          </DashboardQuerySession>
        </AppShell>
      </AiConversationSessionProvider>
    </MeetingMinutesProvider>
  );
}
