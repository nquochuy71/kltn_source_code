"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CUSTOMERS_LIST_QUERY_KEY } from "./CustomerFilters";

export function BackToCustomers() {
  const [href, setHref] = useState("/customers");
  useEffect(() => {
    try {
      const qs = sessionStorage.getItem(CUSTOMERS_LIST_QUERY_KEY);
      if (qs) {
        const t = setTimeout(() => setHref(`/customers?${qs}`), 0);
        return () => clearTimeout(t);
      }
    } catch { /* ignore */ }
  }, []);
  return (
    <Link href={href} className="text-xs font-semibold text-brand-500 hover:text-brand-600 hover:underline">
      ← Danh sách khách hàng
    </Link>
  );
}
