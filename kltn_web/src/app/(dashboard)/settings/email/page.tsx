import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { redirect } from "next/navigation";
import { hasEffectivePermission } from "@/lib/rbac";
import { getEmailSettingsAction } from "@/modules/settings/email-settings";
import { EmailConfigurator } from "./EmailConfigurator";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Cấu hình gửi mail | KLTN ERP/CRM",
  description: "Thiết lập cấu hình gửi email thông báo và nhắc nợ công nợ dịch vụ",
};

export default async function EmailSettingsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const dbUser = await prisma.user.findFirst({
    where: { id: session.user.id, active: true, deletedAt: null },
    select: { id: true, role: true },
  });

  const canAccess =
    dbUser &&
    (dbUser.role === "CEO" ||
      (await hasEffectivePermission(session.user.id, "settings.integrations", dbUser.role)) ||
      (await hasEffectivePermission(session.user.id, "settings.view", dbUser.role)));

  if (!canAccess) {
    redirect("/settings/theme");
  }

  const emailSettings = await getEmailSettingsAction();

  return <EmailConfigurator initialData={emailSettings} />;
}
