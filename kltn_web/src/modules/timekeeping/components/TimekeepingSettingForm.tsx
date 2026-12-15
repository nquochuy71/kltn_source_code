"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Clock, MapPin, Camera, Save, Plus, AlertCircle, CheckCircle2, Check, Navigation, Building2, Smartphone, FileCheck, Layers, SlidersHorizontal, X, PlusCircle, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/common/ConfirmProvider";
import { DateField } from "@/components/ui/date-field";
import { saveTimekeepingSetting, type TimekeepingSettingRecord } from "../actions";
import { SaveSettingSchema } from "../setting-validation";
import type { TimekeepingSetting } from "@prisma/client";

type NumericInput = number | "";
const numericInput = (value: string): NumericInput => value === "" ? "" : Number(value);
const MODULE_KEYS = ["LUNCH_BREAK", "BUFFER_TIME", "GPS_LOCATION", "SELFIE", "WFH", "MOBILE_APP"] as const;

const ROLE_OPTIONS = [
  { code: "CEO", label: "Ban giám đốc" },
  { code: "MANAGER", label: "Trưởng bộ phận" },
  { code: "ACCOUNTANT", label: "Kế toán dịch vụ" },
  { code: "SALES", label: "Kinh doanh" },
  { code: "HR", label: "Nhân sự" },
  { code: "FINANCE", label: "Kế toán nội bộ" },
];

const WEEKDAYS = [
  { code: "T2", label: "T2" },
  { code: "T3", label: "T3" },
  { code: "T4", label: "T4" },
  { code: "T5", label: "T5" },
  { code: "T6", label: "T6" },
  { code: "T7", label: "T7" },
  { code: "CN", label: "CN" },
];

export type ModuleKey =
  | "LUNCH_BREAK"
  | "BUFFER_TIME"
  | "GPS_LOCATION"
  | "SELFIE"
  | "WFH"
  | "MOBILE_APP";

export interface ModuleDefinition {
  key: ModuleKey;
  title: string;
  subtitle: string;
  icon: typeof Clock;
}

const AVAILABLE_MODULES: ModuleDefinition[] = [
  {
    key: "LUNCH_BREAK",
    title: "Nghỉ trưa",
    subtitle: "Cấu hình giờ bắt đầu/kết thúc nghỉ trưa (mặc định 12:00–13:00) và số giờ trừ công.",
    icon: Clock,
  },
  {
    key: "BUFFER_TIME",
    title: "Thời gian Nới lỏng",
    subtitle: "",
    icon: Clock,
  },
  {
    key: "GPS_LOCATION",
    title: "Địa điểm chấm công GPS",
    subtitle: "",
    icon: MapPin,
  },
  {
    key: "SELFIE",
    title: "Chụp ảnh Selfie ",
    subtitle: "",
    icon: Camera,
  },
  {
    key: "WFH",
    title: "Chấm công WFH",
    subtitle: "",
    icon: FileCheck,
  },
  {
    key: "MOBILE_APP",
    title: "Tự động Check-in/Check-out bằng GPS",
    subtitle: "Ứng dụng di động cập nhật GPS nền để tự động ghi nhận vào ca và kết thúc ca.",
    icon: Smartphone,
  },
];



type Props = { record: TimekeepingSettingRecord; onSaved: (setting: TimekeepingSetting) => void };

export function TimekeepingSettingForm({ record, onSaved }: Props) {
  const router = useRouter(), confirm = useConfirm();
  const initial = record.setting;
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [addedModules, setAddedModules] = useState<ModuleKey[]>(() => initial ? [...MODULE_KEYS] : []);
  const [enabledModules, setEnabledModules] = useState<Record<ModuleKey, boolean>>(() => ({
    LUNCH_BREAK: Boolean(initial && initial.lunchBreakDuration > 0),
    BUFFER_TIME: Boolean(initial && (initial.allowEarlyCheckInMinutes > 0 || initial.allowLateCheckOutMinutes > 0)),
    GPS_LOCATION: Boolean(initial && initial.officeLatitude !== null && initial.officeLongitude !== null),
    SELFIE: Boolean(initial?.rolesRequireSelfie.length),
    WFH: initial?.allowRemoteCheckIn ?? false,
    MOBILE_APP: initial?.mobileAppGpsEnabled ?? false,
  }));
  const [effectiveDate, setEffectiveDate] = useState(() => initial?.effectiveDate.toISOString().slice(0, 10) ?? "");
  const [versionNote, setVersionNote] = useState(initial?.versionNote ?? "");
  const [lateThreshold, setLateThreshold] = useState(initial?.lateThreshold ?? "");
  const [standardCheckIn, setStandardCheckIn] = useState(initial?.standardCheckIn ?? "");
  const [standardCheckOut, setStandardCheckOut] = useState(initial?.standardCheckOut ?? "");
  const [workingDays, setWorkingDays] = useState<string[]>(initial?.workingDays ?? []);
  const [specialHolidays] = useState(initial?.specialHolidays ?? "");
  const [standardDaysCount, setStandardDaysCount] = useState<NumericInput>(initial?.standardDaysCount ?? "");
  const [maxWorkHoursPerDay, setMaxWorkHoursPerDay] = useState<NumericInput>(initial?.maxWorkHoursPerDay ?? "");
  const [allowedVarianceHours, setAllowedVarianceHours] = useState<NumericInput>(initial?.allowedVarianceHours ?? "");
  const [remoteApprovalType] = useState(initial?.remoteApprovalType ?? "");
  const [rolesRequireSelfie, setRolesRequireSelfie] = useState<string[]>(initial?.rolesRequireSelfie ?? []);
  const [officeLocation, setOfficeLocation] = useState<{
    name: string; address: string; lat: NumericInput; lng: NumericInput; radiusMeters: NumericInput;
  }>(() => ({ name: initial?.officeName ?? "", address: initial?.officeAddress ?? "",
    lat: initial?.officeLatitude ?? "", lng: initial?.officeLongitude ?? "", radiusMeters: initial?.officeRadiusMeters ?? "" }));
  const [allowRemoteCheckIn, setAllowRemoteCheckIn] = useState(initial?.allowRemoteCheckIn ?? false);
  const [requireWfhApproval, setRequireWfhApproval] = useState(initial?.requireWfhApproval ?? false);
  const [mobileAppGpsEnabled, setMobileAppGpsEnabled] = useState(initial?.mobileAppGpsEnabled ?? false);
  const [autoGpsCheckIn, setAutoGpsCheckIn] = useState(initial?.autoGpsCheckIn ?? false);
  const [lunchBreakStart, setLunchBreakStart] = useState(initial?.lunchBreakStart ?? "");
  const [lunchBreakEnd, setLunchBreakEnd] = useState(initial?.lunchBreakEnd ?? "");
  const [allowEarlyCheckInMinutes, setAllowEarlyCheckInMinutes] = useState<NumericInput>(initial?.allowEarlyCheckInMinutes ?? "");
  const [allowLateCheckOutMinutes, setAllowLateCheckOutMinutes] = useState<NumericInput>(initial?.allowLateCheckOutMinutes ?? "");
  const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
  const lunchBreakDuration: NumericInput = lunchBreakStart && lunchBreakEnd && lunchBreakEnd > lunchBreakStart
    ? Math.round((minutes(lunchBreakEnd) - minutes(lunchBreakStart)) / 60 * 100) / 100 : "";
  const snapshot = JSON.stringify({ effectiveDate, versionNote, lateThreshold, standardCheckIn, standardCheckOut,
    workingDays: [...workingDays].sort(), specialHolidays, standardDaysCount, maxWorkHoursPerDay, allowedVarianceHours,
    remoteApprovalType, rolesRequireSelfie: [...rolesRequireSelfie].sort(), officeLocation, allowRemoteCheckIn,
    requireWfhApproval, mobileAppGpsEnabled, autoGpsCheckIn, lunchBreakStart, lunchBreakEnd,
    allowEarlyCheckInMinutes, allowLateCheckOutMinutes, enabledModules, addedModules: [...addedModules].sort() });
  const [baseline] = useState(snapshot);
  const dirty = snapshot !== baseline;
  useEffect(() => {
    if (!dirty || !record.canEdit) return;
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty, record.canEdit]);

  const enabled = (key: ModuleKey) => addedModules.includes(key) && enabledModules[key];
  const candidate = {
    id: initial?.id, version: initial?.updatedAt.toISOString(), effectiveDate, versionNote, lateThreshold, standardCheckIn, standardCheckOut,
    workingDays, specialHolidays, standardDaysCount, maxWorkHoursPerDay, allowedVarianceHours,
    remoteApprovalType: remoteApprovalType || "Quản lý trực tiếp",
    rolesRequireSelfie: enabled("SELFIE") ? rolesRequireSelfie : [],
    officeLocation: enabled("GPS_LOCATION") ? officeLocation : null,
    allowRemoteCheckIn: enabled("WFH") && allowRemoteCheckIn,
    requireWfhApproval: enabled("WFH") && requireWfhApproval,
    mobileAppGpsEnabled: enabled("MOBILE_APP") && mobileAppGpsEnabled,
    autoGpsCheckIn: enabled("MOBILE_APP") && autoGpsCheckIn,
    lunchBreakStart: enabled("LUNCH_BREAK") ? lunchBreakStart : "00:00",
    lunchBreakEnd: enabled("LUNCH_BREAK") ? lunchBreakEnd : "00:00",
    lunchBreakDuration: enabled("LUNCH_BREAK") ? lunchBreakDuration : 0,
    allowEarlyCheckInMinutes: enabled("BUFFER_TIME") ? allowEarlyCheckInMinutes : 0,
    allowLateCheckOutMinutes: enabled("BUFFER_TIME") ? allowLateCheckOutMinutes : 0,
  };
  const parsed = SaveSettingSchema.safeParse(candidate);
  const validationError = !parsed.success ? parsed.error.issues[0]?.message
    : effectiveDate < record.minimumEffectiveDate ? `Ngày hiệu lực phải từ ${record.minimumEffectiveDate} trở đi.`
    : enabled("SELFIE") && !rolesRequireSelfie.length ? "Vui lòng chọn vai trò yêu cầu chụp selfie hoặc tắt module."
    : enabled("WFH") && !allowRemoteCheckIn ? "Vui lòng bật cho phép chấm công từ xa hoặc tắt module WFH."
    : enabled("MOBILE_APP") && !mobileAppGpsEnabled ? "Vui lòng bật cập nhật GPS hoặc tắt module tự động GPS."
    : null;

  const handleAddModule = (key: ModuleKey) => {
    setAddedModules(current => current.includes(key) ? current : [...current, key]);
    setEnabledModules(current => ({ ...current, [key]: true }));
    if (key === "WFH") setAllowRemoteCheckIn(true);
    if (key === "MOBILE_APP") setMobileAppGpsEnabled(true);
  };
  const handleRemoveModule = (key: ModuleKey) => {
    setAddedModules(current => current.filter(item => item !== key));
    setEnabledModules(current => ({ ...current, [key]: false }));
  };
  const handleToggleModule = (key: ModuleKey) => {
    setEnabledModules(current => ({ ...current, [key]: !current[key] }));
    if (!enabledModules[key] && key === "WFH") setAllowRemoteCheckIn(true);
    if (!enabledModules[key] && key === "MOBILE_APP") setMobileAppGpsEnabled(true);
  };
  const leaveForm = async (target: string) => {
    if (isPending) return;
    if (dirty && record.canEdit && !await confirm({ title: "Rời trang cấu hình?", description: "Các thay đổi chưa lưu sẽ bị bỏ.", confirmLabel: "Rời trang" })) return;
    router.push(target);
  };
  const handleSave = () => {
    if (!dirty || !record.canEdit || isPending || !parsed.success || validationError) return;
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await saveTimekeepingSetting(parsed.data);
        if (!result.success) { setMessage({ type: "error", text: result.error }); return; }
        onSaved(result.data);
      } catch { setMessage({ type: "error", text: "Không thể lưu cấu hình. Vui lòng thử lại." }); }
    });
  };
  const unaddedModules = AVAILABLE_MODULES.filter(item => !addedModules.includes(item.key));
  return (
    <div data-settings-full-width className="min-w-0 space-y-6">
      <button type="button" disabled={isPending} onClick={() => { void leaveForm("/settings/timekeeping"); }}
        className="inline-flex items-center gap-2 text-sm text-zinc-500 hover:text-brand-600 disabled:opacity-50"><ArrowLeft className="h-4 w-4" />Cấu hình chấm công</button>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-xl font-bold text-zinc-900 dark:text-white"><Clock className="h-6 w-6 text-brand-500" />{initial ? "Chi tiết cấu hình chấm công" : "Tạo cấu hình chấm công"}</h1>
        <div className="flex items-center gap-2">
          {dirty && record.canEdit && <button type="button" onClick={handleSave} disabled={isPending || Boolean(validationError)}
            title={validationError || undefined} className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50">
            <Save className="h-4 w-4" />{isPending ? "Đang lưu..." : "Lưu"}</button>}
          {initial && <button type="button" disabled={isPending} onClick={() => { void leaveForm("/settings/timekeeping/new"); }}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-200 px-4 text-sm font-semibold hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900"><Plus className="h-4 w-4" />Tạo mới</button>}
        </div>
      </div>
      {!record.canEdit && <p className="flex items-center gap-2 text-sm text-zinc-500"><Lock className="h-4 w-4" />Phiên bản đã có hiệu lực chỉ được xem. Tạo phiên bản mới để thay đổi chính sách.</p>}
      {message && <div role="alert" className={cn("flex items-center gap-2 rounded-lg border p-3 text-sm", message.type === "error" ? "border-red-200 text-red-600" : "border-brand-200 text-brand-600")}>
        {message.type === "error" ? <AlertCircle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}{message.text}</div>}
      {dirty && record.canEdit && validationError && <p role="status" className="text-sm text-amber-700 dark:text-amber-400">{validationError}</p>}

      {/* Main Configuration Form Card */}
      <fieldset disabled={!record.canEdit || isPending} className="min-w-0 rounded-lg border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950 [&_input:disabled]:cursor-not-allowed [&_input:disabled]:opacity-60 [&_button:disabled]:cursor-not-allowed">
        <div className="grid min-w-0 items-start gap-6 xl:grid-cols-2">
        {/* CORE MANDATORY SECTION (Khung Cốt lõi Bắt buộc) */}
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-zinc-100 dark:border-zinc-900">
            <h2 className="text-xs font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider flex items-center gap-2">
              <Layers className="h-4 w-4 text-brand-500" />
              1. Cấu hình chính
            </h2>
          </div>
          <div className="pt-2">
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-2">
              Lịch tuần làm việc
            </label>
            <div className="flex flex-wrap items-center gap-3">
              {WEEKDAYS.map((day) => {
                const checked = workingDays.includes(day.code);
                return (
                  <label key={day.code} className="flex items-center gap-2 cursor-pointer text-xs font-medium text-zinc-800 dark:text-zinc-200 bg-zinc-50 dark:bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setWorkingDays([...workingDays, day.code]);
                        } else {
                          setWorkingDays(workingDays.filter((d) => d !== day.code));
                        }
                      }}
                      className="h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
                    />
                    {day.label}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 items-end md:grid-cols-3 gap-4 pt-2">
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                Mốc đi muộn
              </label>
              <input
                type="time"
                value={lateThreshold}
                onChange={(e) => setLateThreshold(e.target.value)}
                className="w-full h-10 px-3 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                Giờ vào ca chuẩn
              </label>
              <input
                type="time"
                value={standardCheckIn}
                onChange={(e) => setStandardCheckIn(e.target.value)}
                className="w-full h-10 px-3 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                Giờ ra ca chuẩn
              </label>
              <input
                type="time"
                value={standardCheckOut}
                onChange={(e) => setStandardCheckOut(e.target.value)}
                className="w-full h-10 px-3 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
          </div>



          <div className="grid grid-cols-1 items-end md:grid-cols-3 gap-4 pt-2">
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                Số ngày công chuẩn / tháng
              </label>
              <input
                type="number"
                value={standardDaysCount}
                onChange={(e) => setStandardDaysCount(numericInput(e.target.value))}
                className="w-full h-10 px-3 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                Trần giờ làm tối đa 1 ngày (h)
              </label>
              <input
                type="number"
                step="0.5"
                value={maxWorkHoursPerDay}
                onChange={(e) => setMaxWorkHoursPerDay(numericInput(e.target.value))}
                className="w-full h-10 px-3 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                Ngưỡng lệch giờ việc↔công (h)
              </label>
              <input
                type="number"
                value={allowedVarianceHours}
                onChange={(e) => setAllowedVarianceHours(numericInput(e.target.value))}
                className="w-full h-10 px-3 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
          </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                Áp dụng từ ngày
              </label>
              <DateField
                value={effectiveDate}
                min={record.minimumEffectiveDate}
                disabled={!record.canEdit || isPending}
                onChange={setEffectiveDate}
                className="w-full [&_input]:h-10 [&_input]:bg-zinc-50 [&_input]:text-xs [&_button]:h-10 dark:[&_input]:bg-zinc-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                Ghi chú
              </label>
              <input
                type="text"
                placeholder="VD: Áp dụng quy định Q3/2026 mở rộng"
                value={versionNote}
                onChange={(e) => setVersionNote(e.target.value)}
                className="w-full h-10 px-3 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
          </div>
        </div>

        {/* PROGRESSIVE DISCLOSURE MODULE PICKER SECTION */}
        <div className="min-w-0 space-y-4 border-t border-zinc-100 pt-6 dark:border-zinc-900 xl:border-l xl:border-t-0 xl:pl-6 xl:pt-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-xs font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-brand-500" />
                2.Cấu hình Tùy Chọn
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-zinc-500">
                Đã thêm {addedModules.length} / {AVAILABLE_MODULES.length} Module
              </span>
            </div>
          </div>

          {/* Add Module Quick Picker Bar */}
          {unaddedModules.length > 0 && (
            <div className="bg-zinc-50 dark:bg-zinc-900/60 p-3 rounded-lg border border-zinc-200/80 dark:border-zinc-800 space-y-2">
              <span className="text-[11px] font-bold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                <PlusCircle className="h-3.5 w-3.5 text-brand-500" />
                Bấm vào Module bên dưới để thêm vào Giao diện Cấu hình:
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {unaddedModules.map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => handleAddModule(m.key)}
                      className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg hover:border-brand-500 hover:text-brand-600 dark:hover:text-brand-400 transition-all flex items-center gap-1.5 "
                    >
                      <Icon className="h-3.5 w-3.5 text-brand-500" />
                      <span>{m.title}</span>
                      <Plus className="h-3 w-3 text-zinc-400 ml-0.5" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* DYNAMIC MODULE CARDS */}
          <div className="space-y-3 pt-2">
            {addedModules.map((key) => {
              const def = AVAILABLE_MODULES.find((m) => m.key === key);
              if (!def) return null;
              const Icon = def.icon;
              const isEnabled = enabledModules[key];

              return (
                <div
                  key={key}
                  className={cn(
                    "rounded-lg border p-3 transition-colors",
                    isEnabled
                      ? "bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 "
                      : "bg-zinc-50/70 dark:bg-zinc-900/30 border-zinc-200/60 dark:border-zinc-800/50 opacity-75"
                  )}
                >
                  {/* Card Header & Controls */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <div
                        className={cn(
                          "shrink-0 rounded-lg p-1.5",
                          isEnabled
                            ? "bg-brand-50 text-brand-600 dark:bg-brand-950/50 dark:text-brand-400"
                            : "bg-zinc-100 text-zinc-400 dark:bg-zinc-800"
                        )}
                      >
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {def.title}
                        </h3>
                        {isEnabled && def.subtitle.trim() && (
                          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                            {def.subtitle}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Right Toggle & Remove Buttons */}
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isEnabled}
                        aria-label={`${def.title}: ${isEnabled ? "Đang bật" : "Đang tắt"}`}
                        title={`${isEnabled ? "Tắt" : "Bật"} ${def.title}`}
                        onClick={() => handleToggleModule(key)}
                        disabled={isPending}
                        className={cn(
                          "inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:opacity-50 motion-reduce:transition-none dark:focus-visible:ring-offset-zinc-950",
                          isEnabled ? "bg-brand-600 hover:bg-brand-700" : "bg-zinc-300 hover:bg-zinc-400 dark:bg-zinc-700 dark:hover:bg-zinc-600"
                        )}
                      >
                        <span aria-hidden="true" className={cn(
                          "flex h-5 w-5 items-center justify-center rounded-full bg-white text-brand-600 shadow-sm transition-transform motion-reduce:transition-none",
                          isEnabled ? "translate-x-5" : "translate-x-0"
                        )}>
                          {isEnabled && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRemoveModule(key)}
                        aria-label={`Gỡ ${def.title}`}
                        className="p-1 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-all"
                        title="Gỡ khối này khỏi giao diện"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Card Content Body (Rendered when enabled) */}
                  {isEnabled ? (
                    <div className="mt-3 border-t border-zinc-100 pt-3 dark:border-zinc-900">
                      {key === "LUNCH_BREAK" && (
                        <div className="grid grid-cols-1 items-end sm:grid-cols-3 gap-4">
                          <div>
                            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                              Bắt đầu Nghỉ trưa
                            </label>
                            <input
                              type="time"
                              value={lunchBreakStart}
                              onChange={(e) => setLunchBreakStart(e.target.value)}
                              className="w-full h-9 px-3 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                              Kết thúc Nghỉ trưa
                            </label>
                            <input
                              type="time"
                              value={lunchBreakEnd}
                              onChange={(e) => setLunchBreakEnd(e.target.value)}
                              className="w-full h-9 px-3 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1 flex items-center justify-between">
                              <span>Số giờ trừ nghỉ trưa (h)</span>
                              <span className="text-[10px] text-brand-600 dark:text-brand-400 font-normal">Auto-calculated</span>
                            </label>
                            <input
                              type="number"
                              step="0.1"
                              readOnly
                              value={lunchBreakDuration}
                              className="w-full h-9 px-3 text-xs font-bold rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 text-brand-600 dark:text-brand-400 cursor-not-allowed"
                              title="Tự động tính từ khoảng cách giữa Giờ bắt đầu và Kết thúc nghỉ trưa"
                            />
                          </div>
                        </div>
                      )}

                      {key === "BUFFER_TIME" && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                              Cho phép Check-in sớm trước ca (phút)
                            </label>
                            <input
                              type="number"
                              value={allowEarlyCheckInMinutes}
                              onChange={(e) => setAllowEarlyCheckInMinutes(numericInput(e.target.value))}
                              className="w-full h-9 px-3 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                              Nới lỏng Check-out trễ (phút)
                            </label>
                            <input
                              type="number"
                              value={allowLateCheckOutMinutes}
                              onChange={(e) => setAllowLateCheckOutMinutes(numericInput(e.target.value))}
                              className="w-full h-9 px-3 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                            />
                          </div>
                        </div>
                      )}

                      {key === "GPS_LOCATION" && (
                        <div className="space-y-3">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-zinc-700 dark:text-zinc-300">
                            <Building2 className="h-3.5 w-3.5 text-brand-500" />
                            Vị trí công ty dùng chung
                          </div>

                          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/80">
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <input
                                type="text"
                                aria-label="Tên vị trí công ty"
                                placeholder="Tên vị trí công ty"
                                value={officeLocation.name}
                                onChange={(event) => setOfficeLocation({ ...officeLocation, name: event.target.value })}
                                className="h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-zinc-800 dark:bg-zinc-950"
                              />
                              <input
                                type="text"
                                aria-label="Địa chỉ công ty"
                                placeholder="Địa chỉ"
                                value={officeLocation.address || ""}
                                onChange={(event) => setOfficeLocation({ ...officeLocation, address: event.target.value })}
                                className="h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-zinc-800 dark:bg-zinc-950"
                              />
                              <input
                                type="number"
                                step="any"
                                aria-label="Vĩ độ công ty"
                                placeholder="Vĩ độ"
                                value={officeLocation.lat}
                                onChange={(event) => setOfficeLocation({ ...officeLocation, lat: numericInput(event.target.value) })}
                                className="h-9 rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-zinc-800 dark:bg-zinc-950"
                              />
                              <input
                                type="number"
                                step="any"
                                aria-label="Kinh độ công ty"
                                placeholder="Kinh độ"
                                value={officeLocation.lng}
                                onChange={(event) => setOfficeLocation({ ...officeLocation, lng: numericInput(event.target.value) })}
                                className="h-9 rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-zinc-800 dark:bg-zinc-950"
                              />
                              <input
                                type="number"
                                min={20}
                                max={5000}
                                aria-label="Bán kính chấm công"
                                placeholder="Bán kính (m)"
                                value={officeLocation.radiusMeters}
                                onChange={(event) => setOfficeLocation({ ...officeLocation, radiusMeters: numericInput(event.target.value) })}
                                className="h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-zinc-800 dark:bg-zinc-950"
                              />
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                if (!navigator.geolocation) {
                                  setMessage({ type: "error", text: "Trình duyệt không hỗ trợ định vị GPS." });
                                  return;
                                }
                                navigator.geolocation.getCurrentPosition(
                                  (position) => {
                                    setOfficeLocation({
                                      ...officeLocation,
                                      lat: Number(position.coords.latitude.toFixed(6)),
                                      lng: Number(position.coords.longitude.toFixed(6)),
                                    });
                                    setMessage({ type: "success", text: "Đã cập nhật tọa độ vị trí công ty." });
                                  },
                                  (error) => setMessage({ type: "error", text: `Không thể lấy GPS: ${error.message}` })
                                );
                              }}
                              className="mt-3 flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 transition-colors hover:border-brand-500 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300"
                            >
                              <Navigation className="h-3.5 w-3.5 text-brand-500" />
                              Lấy tọa độ hiện tại
                            </button>
                          </div>

                          <p className="text-[11px] text-zinc-500">
                            Hệ thống chỉ kiểm tra một vùng chấm công của công ty; không còn danh sách chi nhánh hoặc địa điểm khách hàng.
                          </p>
                        </div>
                      )}

                      {key === "SELFIE" && (
                        <div className="space-y-2">
                          <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                            Chọn Bộ phận / Vai trò bắt buộc chụp ảnh Selfie khuôn mặt khi Check-in:
                          </label>
                          <div className="flex flex-wrap items-center gap-3">
                            {ROLE_OPTIONS.map((r) => {
                              const checked = rolesRequireSelfie.includes(r.code);
                              return (
                                <label key={r.code} className="flex items-center gap-2 cursor-pointer text-xs font-medium text-zinc-800 dark:text-zinc-200 bg-zinc-50 dark:bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setRolesRequireSelfie([...rolesRequireSelfie, r.code]);
                                      } else {
                                        setRolesRequireSelfie(rolesRequireSelfie.filter((code) => code !== r.code));
                                      }
                                    }}
                                    className="h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
                                  />
                                  {r.label} ({r.code})
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {key === "WFH" && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                            <input
                              type="checkbox"
                              checked={allowRemoteCheckIn}
                              onChange={(e) => setAllowRemoteCheckIn(e.target.checked)}
                              className="h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
                            />
                            Cho phép chấm công từ xa (Remote / WFH)
                          </label>

                          <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                            <input
                              type="checkbox"
                              checked={requireWfhApproval}
                              onChange={(e) => setRequireWfhApproval(e.target.checked)}
                              className="h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
                            />
                            Bắt buộc có Đơn WFH được duyệt trước
                          </label>
                        </div>
                      )}

                      {key === "MOBILE_APP" && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                            <input
                              type="checkbox"
                              checked={mobileAppGpsEnabled}
                              onChange={(e) => setMobileAppGpsEnabled(e.target.checked)}
                              className="h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
                            />
                            Cho phép ứng dụng cập nhật GPS nền
                          </label>

                          <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                            <input
                              type="checkbox"
                              checked={autoGpsCheckIn}
                              onChange={(e) => setAutoGpsCheckIn(e.target.checked)}
                              className="h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
                            />
                            Tự động Check-in khi vào vùng và Check-out cuối ca
                          </label>
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
        </div>

      </fieldset>


    </div>
  );
}
