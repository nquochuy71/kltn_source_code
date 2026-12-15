"use client";

import { useEffect, useState } from "react";
import { getCustomerServicesHistoryAction } from "../actions";

const labels: Record<string, string> = {
  ACTIVE: "Đang hoạt động",
  PENDING: "Chờ kích hoạt",
  PAUSED: "Tạm ngưng",
  ENDED: "Đã kết thúc",
};

export type History = Awaited<ReturnType<typeof getCustomerServicesHistoryAction>>;

export function useCustomerServicesHistory(customerId: string) {
  const [result, setResult] = useState<{ customerId: string; history: History }>();

  useEffect(() => {
    if (!customerId) return;
    let active = true;
    void getCustomerServicesHistoryAction(customerId)
      .then((history) => {
        if (active) setResult({ customerId, history });
      })
      .catch(() => {
        if (active) setResult({ customerId, history: null });
      });
    return () => { active = false; };
  }, [customerId]);

  return result?.customerId === customerId ? result : undefined;
}

export function CustomerServicesSummaryCard({ customerId, result }: {
  customerId: string;
  result: ReturnType<typeof useCustomerServicesHistory>;
}) {
  if (!customerId) return null;
  if (result?.customerId !== customerId) return <p role="status">Đang tải lịch sử dịch vụ…</p>;
  if (!result.history) return <p role="status">Không tải được lịch sử dịch vụ.</p>;

  const { history } = result;
  return (
    <section className="my-2 rounded-md border border-brand-200 bg-brand-50 p-3 text-sm">
      <h3 className="font-semibold">Dịch vụ của {history.name} {history.fileCode}</h3>
      {history.services.length === 0 ? <p>Chưa có lịch sử dịch vụ.</p> : (
        <ul className="mt-2 space-y-2">
          {history.services.map((service) => (
            <li key={service.id}>
              <p>
                {service.serviceCatalog.name} ({service.serviceCatalog.code}) ·{" "}
                <span className="font-medium text-brand-700">{labels[service.status] ?? service.status}</span>
                {service.negotiatedPrice && ` · ${BigInt(service.negotiatedPrice).toLocaleString("vi-VN")} đ`}
                {service.statusEffectiveAt && ` · ${new Date(service.statusEffectiveAt).toLocaleDateString("vi-VN")}`}
              </p>
              {service.contractLinks.map((link) => (
                <p key={link.id} className="text-zinc-600">
                  {link.contract.contractCode && `HĐ ${link.contract.contractCode}`}
                  {link.contractServiceItem?.applicablePeriod && ` · Kỳ ${link.contractServiceItem.applicablePeriod}`}
                </p>
              ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
