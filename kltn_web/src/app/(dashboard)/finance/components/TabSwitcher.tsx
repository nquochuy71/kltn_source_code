"use client";

import { useState } from "react";
import { InvoiceTab } from "./InvoiceTab";
import { PaymentLedgerTab } from "./PaymentLedgerTab";
import { BankTransferTab } from "./BankTransferTab";
import { FileText, DollarSign, QrCode } from "lucide-react";
import { cn } from "@/lib/utils";
import { FINANCE_TABS, type FinanceTabId } from "@/lib/app-ui";

type TabId = FinanceTabId;
const TAB_ICONS = { invoices: FileText, ledger: DollarSign, "bank-transfers": QrCode };

export function TabSwitcher({ period }: { period: string }) {
  const [activeTab, setActiveTab] = useState<TabId>("invoices");

  const tabs = FINANCE_TABS;

  return (
    <div className="space-y-6">
      {/* Tab Switcher Headers */}
      <div className="flex overflow-x-auto border-b border-zinc-200 dark:border-zinc-800">
        {tabs.map((tab) => {
          const Icon = TAB_ICONS[tab.id];
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "flex shrink-0 items-center gap-2 px-5 py-3.5 text-sm font-semibold transition-all border-b-2 -mb-px focus-visible:outline-brand-500",
                isActive
                  ? "border-brand-500 text-brand-500 font-bold"
                  : "border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
              )}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Render Active Tab */}
      <div className="animate-in fade-in-50 duration-200">
        {activeTab === "invoices" && <InvoiceTab key={period} period={period} />}
        {activeTab === "ledger" && <PaymentLedgerTab key={period} period={period} />}
        {activeTab === "bank-transfers" && <BankTransferTab />}
      </div>
    </div>
  );
}
