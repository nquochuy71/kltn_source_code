import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ForbiddenError } from "@/lib/errors";
import { getUserEffectivePermissions } from "@/lib/rbac";
import { getSalesLeadDetail } from "@/modules/sales/lead-detail";
import { getAssigneesListAction } from "@/modules/sales/actions";
import { LeadDetailPageClient } from "@/modules/sales/components/LeadDetailPageClient";

export const metadata = { title: "Chi tiết cơ hội | ERP/CRM" };

export default async function LeadDetailPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const { id } = await params;
  const { tab } = await searchParams;
  const initialTab = tab === "quote" ? "quote" : "essential";
  const lead = await getSalesLeadDetail(id, session.user).catch((error: unknown) => {
    if (error instanceof ForbiddenError) notFound();
    throw error;
  });
  if (!lead) notFound();
  const [assignees, customFieldDefinitions, catalog, permissions] = await Promise.all([
    getAssigneesListAction(),
    prisma.customFieldDefinition.findMany({
      where: { entityType: "LEAD", active: true },
      select: { id: true, entityType: true, fieldKey: true, fieldLabel: true, fieldType: true, options: true,
        isRequired: true, defaultValue: true, order: true, active: true },
      orderBy: { order: "asc" },
    }),
    prisma.serviceCatalog.findMany({
      where: { active: true, category: { notIn: ["CNTT", "IT"] } },
      select: { id: true, code: true, name: true, category: true, basePrice: true, unit: true, serviceType: true, taxPeriodType: true },
      orderBy: [{ category: "asc" }, { name: "asc" }],
    }),
    getUserEffectivePermissions(session.user.id),
  ]);
  return <LeadDetailPageClient key={`${lead.id}:${initialTab}`} initialTab={initialTab}
    lead={lead} assignees={assignees} customFieldDefinitions={customFieldDefinitions}
    catalog={catalog.map((service) => ({ ...service, basePrice: Number(service.basePrice) }))}
    canEdit={permissions.includes("sales.edit")} canQuote={permissions.includes("sales.quote")}
    canDelete={permissions.includes("sales.delete")} />;
}
