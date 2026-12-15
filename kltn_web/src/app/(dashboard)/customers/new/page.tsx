import { requireRole } from "@/lib/session";
import { prisma } from "@/lib/db";
import { CustomerForm } from "@/modules/crm/CustomerForm";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import type { Role } from "@prisma/client";

export default async function NewCustomerPage() {
  // Only CEO, MANAGER, SALES, or ACCOUNTANT can add customers
  await requireRole(["CEO", "MANAGER", "SALES", "ACCOUNTANT"] as Role[]);

  const staff = await prisma.user.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  const customFieldDefinitions = await prisma.customFieldDefinition.findMany({
    where: { entityType: "CUSTOMER", active: true },
    orderBy: { order: "asc" },
  });

  return (
    <div className="space-y-6">
      <CustomerForm customer={null} staff={staff} customFieldDefinitions={customFieldDefinitions} heading={<div className="flex items-center gap-3">
        <Link href="/customers" className="rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900 p-2 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 transition-all">
          <ChevronLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 md:text-2xl">
            Thêm khách hàng mới
          </h1>
        </div>
      </div>} />
    </div>
  );
}
