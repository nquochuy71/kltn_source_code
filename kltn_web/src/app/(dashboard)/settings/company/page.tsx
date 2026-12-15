import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { redirect } from "next/navigation";
import { getCompanyProfileAction } from "@/modules/settings/org-actions";
import { CompanyConfigurator } from "./CompanyConfigurator";
import { hasEffectivePermission } from "@/lib/rbac";
import { BankAccountManager } from "@/modules/settings/BankAccountManager";
import { listManagedBankAccounts } from "@/modules/settings/bank-account-actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata = {
  title: "Cấu hình Công ty | KLTN ERP/CRM",
  description: "Cấu hình tên công ty, slogan, logo và thông tin liên lạc",
};

export default async function CompanySettingsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const dbUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, role: true },
  });

  const canAccess = 
    dbUser && 
    (dbUser.role === "CEO" || await hasEffectivePermission(session.user.id, "settings.theme", dbUser.role));

  if (!canAccess) {
    redirect("/");
  }

  const [companyProfile, accounts] = await Promise.all([
    getCompanyProfileAction(),
    listManagedBankAccounts(),
  ]);

  return <div data-settings-full-width className="min-w-0 space-y-6">
    <CompanyConfigurator initialData={companyProfile} />
    {accounts && <BankAccountManager accounts={accounts} />}
  </div>;
}
