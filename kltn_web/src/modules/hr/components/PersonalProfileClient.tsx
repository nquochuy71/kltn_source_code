"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  Camera,
  KeyRound,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Save,
  ShieldCheck,
  UserRound,
  UsersRound,
} from "lucide-react";
import { toast } from "sonner";
import { DateField } from "@/components/ui/date-field";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { ROLE_LABEL } from "@/lib/format";
import { homNayIso, isoToVn } from "@/lib/date-vn";
import {
  changeMyPasswordAction,
  updateMyAvatarAction,
  updateMyProfileAction,
  type MyProfileData,
} from "@/modules/hr/profile-actions";
import {
  AVATAR_ACCEPT,
  AVATAR_MAX_SIZE_BYTES,
  AVATAR_MAX_SIZE_LABEL,
  isAllowedAvatarMimeType,
} from "@/modules/hr/profile-avatar-constants";

type PersonalProfileClientProps = {
  initialProfile: MyProfileData;
};

type ContactForm = {
  phone: string;
  birthday: string;
  address: string;
};

type PasswordForm = {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
};

const EMPTY_PASSWORD_FORM: PasswordForm = {
  currentPassword: "",
  newPassword: "",
  confirmPassword: "",
};

export function PersonalProfileClient({ initialProfile }: PersonalProfileClientProps) {
  const router = useRouter();
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const todayIso = homNayIso();
  const [profile, setProfile] = useState(initialProfile);
  const [contactForm, setContactForm] = useState<ContactForm>(() => ({
    phone: initialProfile.phone,
    birthday: initialProfile.birthday,
    address: initialProfile.address,
  }));
  const [passwordForm, setPasswordForm] = useState<PasswordForm>(EMPTY_PASSWORD_FORM);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const remainingLeave = profile.leaveRemaining;

  async function handleAvatarChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!isAllowedAvatarMimeType(file.type)) {
      toast.error("Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.");
      return;
    }
    if (file.size > AVATAR_MAX_SIZE_BYTES) {
      toast.error(`Ảnh đại diện không được vượt quá ${AVATAR_MAX_SIZE_LABEL}.`);
      return;
    }

    setUploadingAvatar(true);
    try {
      const formData = new FormData();
      formData.set("avatar", file);
      const result = await updateMyAvatarAction(formData);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      setProfile((current) => ({ ...current, avatarUrl: result.avatarUrl }));
      toast.success(result.message);
      router.refresh();
    } catch {
      toast.error("Không thể cập nhật ảnh đại diện. Vui lòng thử lại.");
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleProfileSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingProfile(true);
    try {
      const result = await updateMyProfileAction(contactForm);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      setProfile((current) => ({ ...current, ...contactForm }));
      toast.success(result.message);
    } finally {
      setSavingProfile(false);
    }
  }

  async function handlePasswordSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingPassword(true);
    try {
      const result = await changeMyPasswordAction(passwordForm);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      setPasswordForm(EMPTY_PASSWORD_FORM);
      toast.success(result.message);
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-zinc-900 dark:text-white">
          <UserRound className="h-7 w-7 text-brand-500" />
          Hồ sơ cá nhân
        </h1>
      </div>

      <section className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="shrink-0 text-center">
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              disabled={uploadingAvatar}
              className="group relative block rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-wait"
              aria-label="Đổi ảnh đại diện"
              title="Đổi ảnh đại diện"
            >
              <UserAvatar
                name={profile.name}
                avatarUrl={profile.avatarUrl}
                className="h-16 w-16 border-2 border-brand-500 text-xl"
                imageSizes="64px"
              />
              <span className="absolute inset-0 flex items-center justify-center rounded-full bg-zinc-950/55 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                {uploadingAvatar ? (
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                ) : (
                  <Camera className="h-5 w-5" aria-hidden="true" />
                )}
              </span>
            </button>
            <input
              ref={avatarInputRef}
              type="file"
              accept={AVATAR_ACCEPT}
              onChange={handleAvatarChange}
              className="sr-only"
              tabIndex={-1}
            />
            <span className="mt-1 block text-[10px] font-medium text-brand-700 dark:text-brand-300">
              {uploadingAvatar ? "Đang tải..." : "Đổi ảnh"}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xl font-bold text-zinc-900 dark:text-white">{profile.name}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-zinc-500">
              <span className="inline-flex items-center gap-1.5">
                <Mail className="h-4 w-4" /> {profile.email}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4" /> {ROLE_LABEL[profile.role] ?? profile.role}
              </span>
            </div>
          </div>
          <div className="rounded-lg border border-brand-200 bg-brand-50 px-4 py-2 text-sm dark:border-brand-900 dark:bg-brand-950">
            <span className="text-xs font-medium text-zinc-500">Quỹ phép còn lại</span>
            <p className="font-bold text-brand-700 dark:text-brand-300">{remainingLeave}/{profile.annualLeave} ngày</p>
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.75fr)]">
        <form onSubmit={handleProfileSubmit} className="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
          <div className="border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
            <h2 className="flex items-center gap-2 font-semibold text-zinc-900 dark:text-white">
              <UserRound className="h-4 w-4 text-brand-500" />
              Thông tin cá nhân
            </h2>
          </div>

          <div className="space-y-4 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  <Phone className="h-3.5 w-3.5" /> Số điện thoại
                </span>
                <input
                  type="tel"
                  value={contactForm.phone}
                  onChange={(event) => setContactForm((current) => ({ ...current, phone: event.target.value }))}
                  placeholder="Ví dụ: 0901234567"
                  autoComplete="tel"
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none transition focus:border-brand-500 focus:ring-1 focus:ring-brand-500/30 dark:border-zinc-800 dark:bg-zinc-950 dark:text-white"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  <CalendarDays className="h-3.5 w-3.5" /> Ngày sinh
                </span>
                <DateField
                  value={contactForm.birthday}
                  onChange={(birthday) => setContactForm((current) => ({ ...current, birthday }))}
                  max={todayIso}
                />
              </label>
            </div>

            <label className="block">
              <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                <MapPin className="h-3.5 w-3.5" /> Địa chỉ
              </span>
              <textarea
                rows={3}
                value={contactForm.address}
                onChange={(event) => setContactForm((current) => ({ ...current, address: event.target.value }))}
                maxLength={500}
                placeholder="Nhập địa chỉ hiện tại"
                autoComplete="street-address"
                className="w-full resize-y rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-brand-500 focus:ring-1 focus:ring-brand-500/30 dark:border-zinc-800 dark:bg-zinc-950 dark:text-white"
              />
            </label>
          </div>

          <div className="flex justify-end border-t border-zinc-200 px-5 py-4 dark:border-zinc-800">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {savingProfile ? "Đang lưu..." : "Lưu thay đổi"}
            </button>
          </div>
        </form>

        <section className="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
          <div className="border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
            <h2 className="flex items-center gap-2 font-semibold text-zinc-900 dark:text-white">
              <BriefcaseBusiness className="h-4 w-4 text-brand-500" />
              Thông tin công việc
            </h2>
          </div>
          <dl className="divide-y divide-zinc-100 px-5 dark:divide-zinc-800">
            <InfoRow label="Mã nhân viên" value={profile.code} />
            <InfoRow label="Phòng ban" value={profile.departmentName} icon={Building2} />
            <InfoRow label="Vị trí" value={profile.positionName} icon={BriefcaseBusiness} />
            <InfoRow label="Quản lý trực tiếp" value={profile.supervisorName} icon={UsersRound} />
            <InfoRow label="Người duyệt được chỉ định" value={profile.leaveApproverName} icon={UsersRound} />
            <InfoRow label="Loại hợp đồng" value={profile.contractType} />
            <InfoRow label="Hình thức làm việc" value={profile.employmentType} />
            <InfoRow label="Ngày vào làm" value={profile.hireDate ? isoToVn(profile.hireDate) : "Chưa thiết lập"} />
          </dl>
        </section>
      </div>

      <form onSubmit={handlePasswordSubmit} className="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <h2 className="flex items-center gap-2 font-semibold text-zinc-900 dark:text-white">
            <KeyRound className="h-4 w-4 text-brand-500" />
            Đổi mật khẩu
          </h2>
          <p className="mt-1 text-xs text-zinc-500">Mật khẩu mới phải có ít nhất 8 ký tự.</p>
        </div>
        <div className="grid gap-4 p-5 md:grid-cols-3">
          <PasswordField
            label="Mật khẩu hiện tại"
            value={passwordForm.currentPassword}
            autoComplete="current-password"
            onChange={(currentPassword) => setPasswordForm((current) => ({ ...current, currentPassword }))}
          />
          <PasswordField
            label="Mật khẩu mới"
            value={passwordForm.newPassword}
            autoComplete="new-password"
            onChange={(newPassword) => setPasswordForm((current) => ({ ...current, newPassword }))}
          />
          <PasswordField
            label="Xác nhận mật khẩu mới"
            value={passwordForm.confirmPassword}
            autoComplete="new-password"
            onChange={(confirmPassword) => setPasswordForm((current) => ({ ...current, confirmPassword }))}
          />
        </div>
        <div className="flex justify-end border-t border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <button
            type="submit"
            disabled={savingPassword}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <KeyRound className="h-4 w-4" />
            {savingPassword ? "Đang cập nhật..." : "Đổi mật khẩu"}
          </button>
        </div>
      </form>
    </div>
  );
}

function InfoRow({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  icon?: typeof Building2;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3 text-sm">
      <dt className="flex items-center gap-1.5 text-zinc-500">
        {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
        {label}
      </dt>
      <dd className="max-w-[60%] text-right font-medium text-zinc-800 dark:text-zinc-200">{value}</dd>
    </div>
  );
}

function PasswordField({
  label,
  value,
  autoComplete,
  onChange,
}: {
  label: string;
  value: string;
  autoComplete: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold text-zinc-700 dark:text-zinc-300">{label}</span>
      <input
        type="password"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete={autoComplete}
        required
        className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none transition focus:border-brand-500 focus:ring-1 focus:ring-brand-500/30 dark:border-zinc-800 dark:bg-zinc-950 dark:text-white"
      />
    </label>
  );
}
