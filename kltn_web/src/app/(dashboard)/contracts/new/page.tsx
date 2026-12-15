import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/db";
import { homNayIso } from "@/lib/date-vn";
import { getCustomerScopeWhere, getUserEffectivePermissions, requirePermission } from "@/lib/rbac";
import { ContractForm, type ContractInitial } from "@/modules/contract/ContractForm";
import { getAddendumBase } from "@/modules/contract/service";
import { ChevronLeft, Sparkles } from "lucide-react";

export default async function NewContractPage({
  searchParams,
}: {
  searchParams: Promise<{ customerId?: string; parentId?: string; fromLeadId?: string }>;
}) {
  const user = await requireUser();
  await requirePermission(user.id, user.role, "contracts.create");
  const permissions = await getUserEffectivePermissions(user.id);
  const sp = await searchParams;

  const scopeWhere = await getCustomerScopeWhere({ userId: user.id, role: user.role });
  const [customers, serviceCatalogs] = await Promise.all([
    prisma.customer.findMany({
      where: scopeWhere,
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        fileCode: true,
        address: true,
        taxCode: true,
        legalRepName: true,
        legalRepTitle: true,
        customerType: true,
      },
    }),
    prisma.serviceCatalog.findMany({
      where: { active: true },
      orderBy: [{ category: "asc" }, { name: "asc" }],
      select: {
        id: true,
        code: true,
        name: true,
        category: true,
        basePrice: true,
        unit: true,
        serviceType: true,
        taxPeriodType: true,
      },
    }),
  ]);

  const serializedCatalogs = serviceCatalogs.map((sc) => ({
    id: sc.id,
    code: sc.code,
    name: sc.name,
    category: sc.category,
    basePrice: Number(sc.basePrice),
    unit: sc.unit,
    serviceType: sc.serviceType,
    taxPeriodType: sc.taxPeriodType,
  }));

  let initial: ContractInitial | undefined = sp.customerId ? { customerId: sp.customerId } : undefined;
  let isAddendum = false;
  let leadInfo: { id: string; title: string } | null = null;

  if (sp.parentId) {
    const parent = await prisma.contract.findFirst({
      where: { id: sp.parentId, deletedAt: null, customer: scopeWhere },
      select: { id: true, customerId: true },
    });
    const source = parent && await getAddendumBase({ userId: user.id, role: user.role, roles: [] }, parent.customerId, parent.id);
    if (parent && source) {
      isAddendum = true;
      initial = {
        customerId: parent.customerId,
        docType: "PHU_LUC",
        templateKind: "addendum",
        contractType: source.contractType,
        contractCode: source.addendumNo,
        parentContractId: source.parentId,
        refContractNo: source.refContractNo,
        refContractDate: source.refContractDate,
        customerRep: source.customerRep,
        customerRepGender: source.customerRepGender,
        customerRepTitle: source.customerRepTitle,
        partyAPhone: source.partyAPhone,
        billingCycle: source.billingCycle,
        vatPercent: source.vatPercent,
        items: source.items,
      };
    }
  } else if (sp.fromLeadId) {
    const lead = await prisma.lead.findUnique({
      where: { id: sp.fromLeadId, deletedAt: null, status: "WON", linkedCustomer: scopeWhere },
      include: {
        items: {
          where: { status: { not: "REMOVED" } },
        },
      },
    });

    if (lead) {
      const converted = await prisma.contract.findUnique({ where: { sourceLeadId: lead.id }, select: { id: true, deletedAt: true } });
      if (converted && !converted.deletedAt) redirect(`/contracts/${converted.id}`);
      leadInfo = { id: lead.id, title: lead.title };
      const custId = lead.linkedCustomerId || sp.customerId;
      const targetCust = customers.find((c) => c.id === custId);
      const defaultRepTitle = targetCust?.customerType === "HO_KINH_DOANH" ? "Chủ hộ" : "Giám đốc";

      const mappedItems = lead.items.map((it) => {
        const catalog = serializedCatalogs.find((entry) => entry.id === it.serviceCatalogId);
        const yearly = catalog?.code === "KT-BCTC-QTN" || catalog?.serviceType === "YEARLY";
        let itemUnit = "Gói";
        let itemPeriod = "1";
        if (yearly) {
          itemUnit = "Lần";
        } else if (it.billingType === "DINH_KY_THANG") {
          itemUnit = "Tháng";
          itemPeriod = "1";
        } else if (it.billingType === "DINH_KY_QUY") {
          itemUnit = "Quý";
          itemPeriod = "1";
        } else if (it.billingType === "DINH_KY_NAM") {
          itemUnit = "Năm";
          itemPeriod = "1";
        } else if (it.billingType === "ONEOFF" || it.billingType === "VU_VIEC") {
          itemUnit = "Lần";
          itemPeriod = "1";
        }

        return {
          name: it.serviceName,
          unit: itemUnit,
          period: itemPeriod,
          unitPrice: it.unitPrice.toString(),
          serviceCatalogId: it.serviceCatalogId,
          applicablePeriod: it.applicablePeriod,
          newVatPercent: 8,
        };
      });

      const hasRecurring = mappedItems.some((it) => it.unit === "Tháng" || it.unit === "Quý" || it.unit === "Năm");

      initial = {
        customerId: custId || undefined,
        docType: "HOP_DONG",
        templateKind: "company",
        contractType: hasRecurring ? "DINH_KY" : "VU_VIEC",
        billingCycle: lead.taxPeriod === "QUY" ? "QUY" : "THANG",
        paymentTerms: lead.paymentTerms,
        customerRep: targetCust?.legalRepName || null,
        customerRepTitle: targetCust?.legalRepTitle || defaultRepTitle,
        customerRepGender: "Ông",
        partyAPhone: lead.contactPhone || null,
        note: `Hợp đồng lập từ Báo giá cơ hội bán hàng: ${lead.title}`,
        items: mappedItems.length > 0 ? mappedItems : undefined,
      };
    }
  }


  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Link
          href="/contracts"
          className="rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900 p-2 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 transition-all"
        >
          <ChevronLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 md:text-2xl font-display">
            {isAddendum ? "Tạo phụ lục hợp đồng" : "Tạo hợp đồng"}
          </h1>
        </div>
      </div>

      <ContractForm customers={customers} initial={initial} defaultDraftDate={homNayIso()} canExport={permissions.includes("contracts.docx")} serviceCatalogs={serializedCatalogs} />
    </div>
  );
}
