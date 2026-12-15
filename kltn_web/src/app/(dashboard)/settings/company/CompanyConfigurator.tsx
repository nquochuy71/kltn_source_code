"use client";

import { useState, useTransition } from "react";
import { Building2, Save, AlertTriangle, CheckCircle } from "lucide-react";
import { updateCompanyProfileAction } from "@/modules/settings/org-actions";
import { erpButtonClass } from "@/components/ui/erp-button";

type CompanyProfileData = {
  id: string;
  name: string;
  slogan: string | null;
  logoUrl: string | null;
  taxCode?: string | null;
  address: string | null;
  branch?: string | null;
  phone: string | null;
  email: string | null;
  legalRep?: string | null;
  legalRepTitle?: string | null;
};

type Props = {
  initialData: CompanyProfileData;
};

export function CompanyConfigurator({ initialData }: Props) {
  const [isPending, startTransition] = useTransition();
  const [form, setForm] = useState({
    name: initialData.name,
    slogan: initialData.slogan ?? "",
    logoUrl: initialData.logoUrl ?? "",
    taxCode: initialData.taxCode ?? "",
    address: initialData.address ?? "",
    branch: initialData.branch ?? "",
    phone: initialData.phone ?? "",
    email: initialData.email ?? "",
    legalRep: initialData.legalRep ?? "",
    legalRepTitle: initialData.legalRepTitle ?? "Giám Đốc",
  });

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!form.name.trim()) {
      setErrorMsg("Tên công ty không được để trống.");
      return;
    }

    startTransition(async () => {
      const res = await updateCompanyProfileAction(form);
      if (res.success) {
        setSuccessMsg(res.message ?? "Cập nhật thành công!");
      } else {
        setErrorMsg(res.error ?? "Đã xảy ra lỗi hệ thống.");
      }
    });
  };

  return (
    <div className="min-w-0 space-y-6">
      {/* Title */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-4">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-zinc-900 md:text-2xl flex items-center gap-2">
            <Building2 className="h-6 w-6 shrink-0 text-brand-500" />
            <span>Thông tin công ty</span>
          </h1>
        </div>
        <button
          type="submit"
          form="company-profile-form"
          disabled={isPending}
          className={erpButtonClass("primary", "md", "shrink-0")}
        >
          <Save className="h-4 w-4" />
          {isPending ? "Đang lưu..." : "Lưu cấu hình"}
        </button>
      </header>

      {/* Status Messages */}
      {errorMsg && (
        <div role="alert" className="rounded-lg bg-red-50 border border-red-200/50 p-4 text-xs font-medium text-red-700 flex items-center gap-2 animate-in fade-in slide-in-from-top-2 duration-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div role="status" className="rounded-lg bg-green-50 border border-green-200/50 p-4 text-xs font-medium text-green-700 flex items-center gap-2 animate-in fade-in slide-in-from-top-2 duration-200">
          <CheckCircle className="h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Config Form */}
      <form id="company-profile-form" onSubmit={handleSubmit} className="grid min-w-0 items-start gap-6 xl:grid-cols-3">
        {/* Section 1: Thông tin Chung */}
        <section aria-labelledby="company-identity-title" className="min-w-0 space-y-5 rounded-xl border border-zinc-200 bg-white p-5 sm:p-6">
          <h2 id="company-identity-title" className="border-b border-zinc-100 pb-3 text-base font-semibold text-zinc-900">
            Nhận diện doanh nghiệp
          </h2>
          <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-1">
            {/* Company Name */}
            <div className="min-w-0 space-y-1.5 sm:col-span-2 xl:col-span-1">
              <label htmlFor="company-name" className="text-xs font-bold text-zinc-700">
                Tên công ty (pháp nhân) <span className="text-red-500">*</span>
              </label>
              <input id="company-name"
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3.5 py-2 border border-zinc-200 rounded-lg bg-white text-sm transition-colors hover:border-brand-300 focus:outline-none focus:ring-2 focus:ring-brand-500/15 focus:border-brand-500 text-zinc-800"
                placeholder="Ví dụ: CÔNG TY CỔ PHẦN DỊCH VỤ DOANH NGHIỆP VIỆT NAM"
                required
              />
            </div>

            {/* Slogan */}
            <div className="space-y-1.5">
              <label htmlFor="company-slogan" className="text-xs font-bold text-zinc-700">Khẩu hiệu / Slogan</label>
              <input id="company-slogan"
                type="text"
                value={form.slogan}
                onChange={(e) => setForm({ ...form, slogan: e.target.value })}
                className="w-full px-3.5 py-2 border border-zinc-200 rounded-lg bg-white text-sm transition-colors hover:border-brand-300 focus:outline-none focus:ring-2 focus:ring-brand-500/15 focus:border-brand-500 text-zinc-800"
                placeholder="Ví dụ: Đồng hành phát triển cùng doanh nghiệp"
              />
            </div>

            {/* Logo URL */}
            <div className="space-y-1.5">
              <label htmlFor="company-logoUrl" className="text-xs font-bold text-zinc-700">Đường dẫn Logo (URL)</label>
              <input id="company-logoUrl"
                type="text"
                value={form.logoUrl}
                onChange={(e) => setForm({ ...form, logoUrl: e.target.value })}
                className="w-full px-3.5 py-2 border border-zinc-200 rounded-lg bg-white text-sm transition-colors hover:border-brand-300 focus:outline-none focus:ring-2 focus:ring-brand-500/15 focus:border-brand-500 text-zinc-800"
                placeholder="Ví dụ: /logo.png hoặc https://..."
              />
            </div>
          </div>
        </section>

        {/* Section 2: Thông tin Pháp lý Bên B Ký Hợp Đồng */}
        <section aria-labelledby="company-legal-title" className="min-w-0 space-y-5 rounded-xl border border-zinc-200 bg-white p-5 sm:p-6 xl:col-span-2">
          <h2 id="company-legal-title" className="border-b border-zinc-100 pb-3 text-base font-semibold text-zinc-900">
            Thông tin pháp lý & liên hệ
          </h2>
          <div className="grid min-w-0 gap-4 sm:grid-cols-2 2xl:grid-cols-3">
            {/* Tax Code */}
            <div className="space-y-1.5">
              <label htmlFor="company-taxCode" className="text-xs font-bold text-zinc-700">
                Mã số thuế
              </label>
              <input id="company-taxCode"
                type="text"
                value={form.taxCode}
                onChange={(e) => setForm({ ...form, taxCode: e.target.value })}
                className="w-full px-3.5 py-2 border border-zinc-200 rounded-lg bg-white text-sm transition-colors hover:border-brand-300 focus:outline-none focus:ring-2 focus:ring-brand-500/15 focus:border-brand-500 text-zinc-800"
                placeholder="Ví dụ: 0314379237"
              />
            </div>

            {/* Phone */}
            <div className="space-y-1.5">
              <label htmlFor="company-phone" className="text-xs font-bold text-zinc-700">Số điện thoại liên hệ</label>
              <input id="company-phone"
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full px-3.5 py-2 border border-zinc-200 rounded-lg bg-white text-sm transition-colors hover:border-brand-300 focus:outline-none focus:ring-2 focus:ring-brand-500/15 focus:border-brand-500 text-zinc-800"
                placeholder="Ví dụ: 028.38123456"
              />
            </div>

            {/* Email */}
            <div className="space-y-1.5">
              <label htmlFor="company-email" className="text-xs font-bold text-zinc-700">Email công ty</label>
              <input id="company-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3.5 py-2 border border-zinc-200 rounded-lg bg-white text-sm transition-colors hover:border-brand-300 focus:outline-none focus:ring-2 focus:ring-brand-500/15 focus:border-brand-500 text-zinc-800"
                placeholder="Ví dụ: contact@dhpsolutions.com"
              />
            </div>

            {/* Branch */}
            <div className="space-y-1.5">
              <label htmlFor="company-branch" className="text-xs font-bold text-zinc-700">Chi nhánh / Văn phòng</label>
              <input id="company-branch"
                type="text"
                value={form.branch}
                onChange={(e) => setForm({ ...form, branch: e.target.value })}
                className="w-full px-3.5 py-2 border border-zinc-200 rounded-lg bg-white text-sm transition-colors hover:border-brand-300 focus:outline-none focus:ring-2 focus:ring-brand-500/15 focus:border-brand-500 text-zinc-800"
                placeholder="Ví dụ: Văn phòng giao dịch TP.HCM"
              />
            </div>

            {/* Legal Rep Name */}
            <div className="space-y-1.5">
              <label htmlFor="company-legalRep" className="text-xs font-bold text-zinc-700">
                Người đại diện pháp luật
              </label>
              <input id="company-legalRep"
                type="text"
                value={form.legalRep}
                onChange={(e) => setForm({ ...form, legalRep: e.target.value })}
                className="w-full px-3.5 py-2 border border-zinc-200 rounded-lg bg-white text-sm transition-colors hover:border-brand-300 focus:outline-none focus:ring-2 focus:ring-brand-500/15 focus:border-brand-500 text-zinc-800"
                placeholder="Ví dụ: NGUYỄN VĂN AN"
              />
            </div>

            {/* Legal Rep Title */}
            <div className="space-y-1.5">
              <label htmlFor="company-legalRepTitle" className="text-xs font-bold text-zinc-700">
                Chức vụ người đại diện
              </label>
              <input id="company-legalRepTitle"
                type="text"
                value={form.legalRepTitle}
                onChange={(e) => setForm({ ...form, legalRepTitle: e.target.value })}
                className="w-full px-3.5 py-2 border border-zinc-200 rounded-lg bg-white text-sm transition-colors hover:border-brand-300 focus:outline-none focus:ring-2 focus:ring-brand-500/15 focus:border-brand-500 text-zinc-800"
                placeholder="Ví dụ: Giám Đốc"
              />
            </div>

            {/* Address */}
            <div className="min-w-0 space-y-1.5 sm:col-span-2 2xl:col-span-3">
              <label htmlFor="company-address" className="text-xs font-bold text-zinc-700">Địa chỉ trụ sở chính</label>
              <input id="company-address"
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full px-3.5 py-2 border border-zinc-200 rounded-lg bg-white text-sm transition-colors hover:border-brand-300 focus:outline-none focus:ring-2 focus:ring-brand-500/15 focus:border-brand-500 text-zinc-800"
                placeholder="Ví dụ: 123 Đường Ba Tháng Hai, Phường 11, Quận 10, TP. Hồ Chí Minh"
              />
            </div>
          </div>
        </section>
      </form>
    </div>
  );
}
