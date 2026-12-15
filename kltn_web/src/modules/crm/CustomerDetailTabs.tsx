"use client";

import { useId, useState, type ReactNode } from "react";
import { useCustomerProfile } from "./CustomerProfileWorkspace";

const tabs = [
  { key: "overview", label: "Thông tin chung" },
  { key: "tax", label: "Kế toán thuế" },
  { key: "service", label: "Dịch vụ & Phân công" },
  { key: "contracts", label: "Hợp đồng" },
  { key: "documents", label: "Tài liệu" },
  { key: "history", label: "Lịch sử khách hàng" },
] as const;

export function CustomerDetailTabs({ overview, tax, service, contracts, documents, history, contractCount, documentCount }: {
  overview: ReactNode;
  tax: ReactNode;
  service: ReactNode;
  contracts: ReactNode;
  documents: ReactNode;
  history: ReactNode;
  contractCount: number;
  documentCount: number;
}) {
  const prefix = useId();
  const profile = useCustomerProfile();
  const [activeIndex, setActiveIndex] = useState(0);
  const active = profile ? Math.max(0, tabs.findIndex((tab) => tab.key === profile.activeTab)) : activeIndex;
  const setActive = (index: number) => profile ? profile.setActiveTab(tabs[index].key) : setActiveIndex(index);
  const panels = { overview, tax, service, contracts, documents, history };

  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 sm:p-6">
      <div role="tablist" aria-label="Hồ sơ khách hàng"
        className="mb-5 flex overflow-x-auto border-b border-zinc-200">
        {tabs.map(({ key, label }, index) => {
          const count = key === "contracts" ? contractCount : key === "documents" ? documentCount : null;
          return (
            <button key={key} id={prefix + "-tab-" + key} type="button" role="tab"
              aria-selected={active === index} aria-controls={prefix + "-panel-" + key} tabIndex={active === index ? 0 : -1}
              onClick={() => setActive(index)}
              onKeyDown={(event) => {
                const next = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length,
                  Home: 0, End: tabs.length - 1 }[event.key];
                if (next === undefined) return;
                event.preventDefault();
                setActive(next);
                document.getElementById(prefix + "-tab-" + tabs[next].key)?.focus();
              }}
              className={"inline-flex shrink-0 items-center gap-2 border-x border-t px-4 py-3 text-sm focus-visible:outline-brand-500 "
                + (active === index ? "border-zinc-200 border-t-brand-600 bg-white text-brand-700" : "border-transparent text-zinc-500 hover:bg-zinc-50")}>
              <span>{label}</span>
              {count !== null && <span className="rounded-full bg-zinc-100 px-1.5 text-xs tabular-nums text-zinc-600">{count}</span>}
            </button>
          );
        })}
      </div>
      {tabs.map(({ key }, index) => (
        <div key={key} id={prefix + "-panel-" + key} role="tabpanel" aria-labelledby={prefix + "-tab-" + key}
          hidden={active !== index} tabIndex={0}>
          {panels[key]}
        </div>
      ))}
    </div>
  );
}
