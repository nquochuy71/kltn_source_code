"use client";

import { useState, useTransition } from "react";
import {
  ExternalLink,
  Loader2,
  LogOut,
  PlugZap,
  Save,
  ShieldCheck,
  Video,
} from "lucide-react";
import { toast } from "sonner";
import {
  disconnectGoogleOAuthAction,
  saveGoogleOAuthSettingsAction,
  type GoogleIntegrationOverview,
} from "@/modules/google/settings-actions";

const inputClassName =
  "h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 disabled:cursor-not-allowed disabled:bg-zinc-50 disabled:text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:disabled:bg-zinc-900";

function ConfigurationField({
  id,
  label,
  description,
  type = "text",
  placeholder,
  value,
  onChange,
}: {
  id: string;
  label: string;
  description?: string;
  type?: "text" | "password";
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label htmlFor={id} className="block">
      <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">{label}</span>
      <input
        id={id}
        name={id}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete={type === "password" ? "new-password" : "off"}
        className={`${inputClassName} mt-1.5`}
      />
      {description && <span className="mt-1.5 block text-[11px] leading-4 text-zinc-500">{description}</span>}
    </label>
  );
}

export function GoogleOAuthConfigurator({
  initialOverview,
  redirectUri,
}: {
  initialOverview: GoogleIntegrationOverview;
  redirectUri: string;
}) {
  const [overview, setOverview] = useState(initialOverview);
  const [projectId, setProjectId] = useState(initialOverview.settings.projectId);
  const [workspaceDomain, setWorkspaceDomain] = useState(initialOverview.settings.workspaceDomain);
  const [clientId, setClientId] = useState(initialOverview.settings.clientId);
  const [clientSecret, setClientSecret] = useState("");
  const [isSaving, startSaving] = useTransition();
  const [isDisconnecting, startDisconnecting] = useTransition();
  const isConfigured = overview.settings.configured && overview.settings.encryptionConfigured;

  const saveConfiguration = () => {
    startSaving(async () => {
      const result = await saveGoogleOAuthSettingsAction({
        projectId,
        workspaceDomain,
        clientId,
        clientSecret,
      });
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      setOverview(result.data);
      setClientSecret("");
      toast.success(result.message ?? "Đã lưu cấu hình Google OAuth.");
    });
  };

  const disconnect = () => {
    startDisconnecting(async () => {
      const result = await disconnectGoogleOAuthAction();
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      setOverview(result.data);
      toast.success(result.message ?? "Đã ngắt kết nối Google.");
    });
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
      <header className="flex flex-col justify-between gap-3 border-b border-zinc-200 pb-5 sm:flex-row sm:items-center dark:border-zinc-800">
        <div>
          <h1 className="text-2xl font-bold text-zinc-950 dark:text-zinc-50">Google OAuth & Meet</h1>
        </div>
        <span
          className={isConfigured
            ? "inline-flex w-fit items-center gap-2 rounded-[5px] border-2 border-emerald-600 bg-emerald-600 px-3 py-1 text-xs font-semibold text-white"
            : "inline-flex w-fit items-center gap-2 rounded-[5px] border-2 border-[var(--status-unconfigured)] bg-[var(--status-unconfigured)] px-3 py-1 text-xs font-semibold text-white"}
        >
          <span className="h-2 w-2 rounded-full bg-white" aria-hidden="true" />
          {isConfigured ? "Đã cấu hình" : "Chưa cấu hình"}
        </span>
      </header>

      <section className="grid gap-4 md:grid-cols-[minmax(0,1fr)_320px]">
        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-start gap-3 border-b border-zinc-200 p-5 dark:border-zinc-800">
            <Video className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold text-zinc-950 dark:text-zinc-50">Thông tin Google Cloud OAuth</h2>
              <p className="mt-1 text-xs leading-5 text-zinc-500">
                Cấu hình OAuth dùng chung toàn hệ thống; mỗi nhân viên vẫn kết nối tài khoản Google riêng.
              </p>
            </div>
          </div>

          <form
            className="space-y-5 p-5"
            aria-label="Cấu hình Google OAuth"
            onSubmit={(event) => {
              event.preventDefault();
              saveConfiguration();
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <ConfigurationField id="google-project-id" label="Google Cloud Project ID" placeholder="Ví dụ: kltn-erp-production" value={projectId} onChange={setProjectId} />
              <ConfigurationField id="google-workspace-domain" label="Tên miền Google Workspace" placeholder="Ví dụ: congty.vn" value={workspaceDomain} onChange={setWorkspaceDomain} description="Để trống nếu công ty chưa sử dụng Google Workspace riêng." />
            </div>

            <ConfigurationField id="google-client-id" label="OAuth Client ID" placeholder="Nhập Client ID từ Google Cloud Console" value={clientId} onChange={setClientId} />
            <ConfigurationField
              id="google-client-secret"
              label="OAuth Client Secret"
              type="password"
              placeholder={overview.settings.clientSecretLastFour ? `Đã lưu khóa kết thúc bằng ••••${overview.settings.clientSecretLastFour}` : "Nhập Client Secret"}
              value={clientSecret}
              onChange={setClientSecret}
              description="Để trống nếu không muốn thay đổi khóa đã lưu."
            />

            <label htmlFor="google-redirect-uri" className="block">
              <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">URI chuyển hướng</span>
              <input id="google-redirect-uri" type="text" readOnly value={redirectUri} className={`${inputClassName} mt-1.5 font-mono text-xs`} />
              <span className="mt-1.5 block text-[11px] leading-4 text-zinc-500">
                URI này được theo dõi trong Authorized redirect URIs trong Google Cloud Console.
              </span>
            </label>

            <div className="flex flex-wrap justify-end gap-2 border-t border-zinc-200 pt-5 dark:border-zinc-800">
              <button type="submit" disabled={isSaving} className="inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-300 px-4 text-sm font-semibold text-zinc-700 disabled:cursor-wait disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300">
                {isSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}
                Lưu cấu hình
              </button>
              {overview.connection.connected ? (
                <button type="button" disabled={isDisconnecting} onClick={disconnect} className="inline-flex h-9 items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white disabled:cursor-wait disabled:opacity-50">
                  {isDisconnecting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LogOut className="h-4 w-4" aria-hidden="true" />}
                  Ngắt kết nối
                </button>
              ) : (
                <a
                  href="/api/integrations/google/connect?returnTo=%2Fsettings%2Fgoogle"
                  aria-disabled={!isConfigured}
                  onClick={(event) => { if (!isConfigured) event.preventDefault(); }}
                  className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                >
                  <PlugZap className="h-4 w-4" aria-hidden="true" />
                  Kết nối Google
                </a>
              )}
            </div>
          </form>
        </div>

        <aside className="space-y-4">
          <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-brand-600" aria-hidden="true" /><h2 className="text-sm font-bold text-zinc-950 dark:text-zinc-50">Trạng thái tài khoản</h2></div>
            <p className="mt-3 text-xs leading-5 text-zinc-600 dark:text-zinc-400">
              {overview.connection.connected
                ? `Đã kết nối${overview.connection.googleEmail ? `: ${overview.connection.googleEmail}` : " tài khoản Google"}.`
                : "Tài khoản hiện tại chưa kết nối Google."}
            </p>
            {!overview.settings.encryptionConfigured && (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                Cần khai báo GOOGLE_OAUTH_ENCRYPTION_KEY trước khi lưu bí mật và token.
              </p>
            )}
            <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-brand-300">
              Mở Google Cloud Console <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>

        </aside>
      </section>
    </div>
  );
}
