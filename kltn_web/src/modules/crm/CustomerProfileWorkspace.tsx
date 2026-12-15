"use client";

import { createContext, useContext, useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import { toast } from "sonner";
import type { User } from "@prisma/client";
import type { CustomFieldDefinitionDto } from "@/lib/custom-fields/types";
import { saveCustomerProfileAction } from "./customerActions";
import type { CustomerFormData } from "./customer-profile-data";
import { customerProfileDraft, profileFormData, profileTabForField, type CustomerProfileDraft, type ProfileField } from "./customer-profile-draft";

type ProfileContext = {
  draft: CustomerProfileDraft;
  canEdit: boolean;
  pending: boolean;
  staff: Pick<User, "id" | "name">[];
  definitions: CustomFieldDefinitionDto[];
  activeField: string | null;
  setActiveField: (field: string | null) => void;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  update: (field: ProfileField, value: string | boolean) => void;
  updateCustom: (field: string, value: unknown) => void;
  errors: Record<string, string>;
};
const Context = createContext<ProfileContext | null>(null);
export function useCustomerProfile() { return useContext(Context); }

export function CustomerProfileWorkspace({ header, actions, children, customer, canEdit, staff, customFieldDefinitions }: {
  header: ReactNode;
  actions: ReactNode;
  children: ReactNode;
  customer: CustomerFormData;
  canEdit: boolean;
  staff: Pick<User, "id" | "name">[];
  customFieldDefinitions: CustomFieldDefinitionDto[];
}) {
  const router = useRouter();
  const [baseline, setBaseline] = useState(() => customerProfileDraft(customer));
  const [draft, setDraft] = useState(() => customerProfileDraft(customer));
  const [activeField, setActiveField] = useState<string | null>(null);
  const [activeTab, setTab] = useState("overview");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function update(field: ProfileField, value: string | boolean) {
    if (!canEdit || pending) return;
    setDraft((previous) => {
      const next = { ...previous, [field]: value };
      if (field === "taxCode" && previous.customerType === "HO_KINH_DOANH" && /^\d{12}$/.test(String(value))) next.identityCard = String(value);
      if (field === "identityCard" && previous.customerType === "HO_KINH_DOANH" && /^\d{12}$/.test(previous.taxCode)) next.taxCode = String(value);
      return next;
    });
    setErrors((previous) => { const next = { ...previous }; delete next[field]; return next; });
    setError("");
  }

  function cancel() {
    setDraft(structuredClone(baseline)); setActiveField(null); setErrors({}); setError("");
  }

  function save() {
    if (!canEdit || pending || !dirty) return;
    setActiveField(null);
    startTransition(async () => {
      try {
        const result = await saveCustomerProfileAction(customer.id, profileFormData(draft));
        if (!result.ok) {
          const fields = result.fieldErrors ?? {};
          setErrors(fields); setError(result.error);
          const first = Object.keys(fields)[0];
          if (first) { setTab(profileTabForField(first)); setActiveField(first); }
          toast.error(result.error);
          return;
        }
        if (!result.data) throw new Error("Missing saved customer profile");
        const saved = customerProfileDraft(result.data);
        setBaseline(saved); setDraft(saved); setErrors({}); setError("");
        toast.success("Đã lưu hồ sơ khách hàng");
        router.refresh();
      } catch {
        setError("Không thể lưu hồ sơ. Vui lòng kiểm tra kết nối và thử lại.");
      }
    });
  }

  const context: ProfileContext = { draft: { ...draft, serviceStatus: customer.serviceStatus }, canEdit, pending, staff, definitions: customFieldDefinitions, activeField, setActiveField,
    activeTab, setActiveTab: (tab) => { setTab(tab); setActiveField(null); }, update,
    updateCustom: (field, value) => {
      if (!canEdit || pending) return;
      setDraft((previous) => {
        const customFields = { ...previous.customFields, [field]: value };
        const savedValue = baseline.customFields[field];
        const empty = (item: unknown) => item == null || item === "" || (Array.isArray(item) && item.length === 0);
        // Returning an initially empty field to blank must also clear its dirty state.
        if (empty(value) && empty(savedValue)) {
          if (Object.hasOwn(baseline.customFields, field)) customFields[field] = savedValue;
          else delete customFields[field];
        }
        return { ...previous, customFields };
      });
      setErrors((previous) => { const next = { ...previous }; delete next[`custom.${field}`]; return next; });
      setError("");
    }, errors };

  return <Context.Provider value={context}><div className="space-y-6">
    <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      {header}
      <div className="flex flex-wrap items-center gap-2">
        <div inert={dirty || pending}>{actions}</div>
        {canEdit && dirty && <><button type="button" onClick={save} disabled={pending} aria-busy={pending}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50">
          <Save className="h-4 w-4" aria-hidden="true" />{pending ? "Đang lưu…" : "Lưu"}
        </button>
        <button type="button" onClick={cancel} disabled={pending}
          className="inline-flex h-10 items-center rounded-lg border border-zinc-200 bg-white px-4 text-sm font-medium text-zinc-600 hover:bg-zinc-50 disabled:opacity-50">Hủy</button>
        </>}
      </div>
    </header>
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
      <p>{error}</p>{Object.entries(errors).length > 0 && <ul className="mt-1 list-disc pl-5">{Object.entries(errors).map(([field, message]) =>
        <li key={field}><button type="button" className="text-left underline" onClick={() => { setTab(profileTabForField(field)); setActiveField(field); }}>{message}</button></li>)}</ul>}
    </div>}
    {children}
  </div></Context.Provider>;
}
