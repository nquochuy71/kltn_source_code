"use client";

import { useState, useTransition } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Key,
  Loader2,
  Mail,
  Save,
  Send,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { erpButtonClass } from "@/components/ui/erp-button";
import {
  saveEmailSettingsAction,
  testSendEmailAction,
  testSmtpConnectionAction,
} from "@/modules/settings/email-settings";
import type {
  EmailProvider,
  PublicEmailSettings,
  SmtpEncryption,
} from "@/modules/settings/email-config";

const inputClass = "w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/20 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100";
const labelClass = "mb-1 block text-xs font-semibold text-zinc-700 dark:text-zinc-300";

export function EmailConfigurator({ initialData }: { initialData: PublicEmailSettings }) {
  const [provider, setProvider] = useState<EmailProvider>(initialData.provider);
  const [savedProvider, setSavedProvider] = useState<EmailProvider>(initialData.provider);
  const [fromEmail, setFromEmail] = useState(initialData.fromEmail);
  const [fromName, setFromName] = useState(initialData.fromName);
  const [apiKey, setApiKey] = useState("");
  const [smtpPassword, setSmtpPassword] = useState("");
  const [smtpName, setSmtpName] = useState(initialData.smtp.name);
  const [smtpHost, setSmtpHost] = useState(initialData.smtp.host);
  const [smtpPort, setSmtpPort] = useState(String(initialData.smtp.port));
  const [smtpEncryption, setSmtpEncryption] = useState<SmtpEncryption>(initialData.smtp.encryption);
  const [smtpUsername, setSmtpUsername] = useState(initialData.smtp.username);
  const [testEmail, setTestEmail] = useState("");
  const [isConfigured, setIsConfigured] = useState(initialData.configured);
  const [credentialLastFour, setCredentialLastFour] = useState(initialData.credentialLastFour);
  const [configSource, setConfigSource] = useState(initialData.source);
  const [isSaving, startSaving] = useTransition();
  const [isTesting, startTesting] = useTransition();
  const [isVerifying, startVerifying] = useTransition();

  const canReuseCredential = configSource === "DATABASE"
    && savedProvider === provider
    && Boolean(credentialLastFour);

  const buildSmtpPayload = () => ({
    provider: "SMTP" as const,
    name: smtpName.trim(),
    authMethod: "USERNAME" as const,
    host: smtpHost.trim(),
    port: Number(smtpPort),
    encryption: smtpEncryption,
    username: smtpUsername.trim(),
    password: smtpPassword.trim() || undefined,
    fromEmail: fromEmail.trim(),
    fromName: fromName.trim(),
  });

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    if (!initialData.canManage) {
      toast.error("Bạn không có quyền thay đổi cấu hình email.");
      return;
    }
    if (!initialData.encryptionConfigured) {
      toast.error("Thiếu EMAIL_SETTINGS_ENCRYPTION_KEY.");
      return;
    }
    if (!fromEmail.trim()) {
      toast.error("Vui lòng nhập Email người gửi.");
      return;
    }
    if (provider === "RESEND" && !apiKey.trim() && !canReuseCredential) {
      toast.error("Vui lòng nhập Resend API Key.");
      return;
    }
    if (provider === "SMTP" && !smtpPassword.trim() && !canReuseCredential) {
      toast.error("Vui lòng nhập Password SMTP.");
      return;
    }

    startSaving(async () => {
      const payload = provider === "SMTP"
        ? buildSmtpPayload()
        : {
            provider: "RESEND" as const,
            apiKey: apiKey.trim() || undefined,
            fromEmail: fromEmail.trim(),
            fromName: fromName.trim(),
          };
      try {
        const result = await saveEmailSettingsAction(payload);
        if (!result.success) {
          toast.error(result.error || "Không thể lưu cấu hình email.");
          return;
        }

        toast.success(result.message);
        setIsConfigured(result.data.configured);
        setSavedProvider(result.data.provider);
        setConfigSource(result.data.source);
        setCredentialLastFour(result.data.credentialLastFour);
        setApiKey("");
        setSmtpPassword("");
      } catch {
        toast.error("Không thể kết nối máy chủ khi lưu cấu hình.");
      }
    });
  };

  const handleVerifySmtp = () => {
    if (!smtpPassword.trim() && !canReuseCredential) {
      toast.error("Vui lòng nhập Password SMTP.");
      return;
    }

    startVerifying(async () => {
      try {
        const result = await testSmtpConnectionAction(buildSmtpPayload());
        if (result.success) {
          toast.success(result.message);
        } else {
          toast.error(result.error || "Kết nối SMTP thất bại.");
        }
      } catch {
        toast.error("Không thể kiểm tra kết nối SMTP.");
      }
    });
  };

  const handleTestSend = (event: React.FormEvent) => {
    event.preventDefault();
    if (!testEmail.trim()) {
      toast.error("Vui lòng nhập email người nhận.");
      return;
    }

    startTesting(async () => {
      try {
        const result = await testSendEmailAction(testEmail.trim());
        if (result.success) {
          toast.success(result.message);
        } else {
          toast.error(result.error || "Gửi email kiểm tra thất bại.");
        }
      } catch {
        toast.error("Không thể gửi email kiểm tra.");
      }
    });
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-brand-600 p-2.5 text-white">
              <Mail className="h-6 w-6" />
            </div>
            <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-50">Cấu hình gửi Email</h2>
          </div>
          {isConfigured ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600 bg-emerald-600 px-3 py-1 text-xs font-semibold text-white">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {savedProvider} · {configSource === "DATABASE" ? "Database mã hóa" : ".env fallback"}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-600 bg-amber-600 px-3 py-1 text-xs font-semibold text-white">
              <AlertCircle className="h-3.5 w-3.5" />
              Chưa cấu hình
            </span>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-xs dark:border-zinc-800 dark:bg-zinc-950 lg:col-span-2">
          <form onSubmit={handleSave} className="space-y-5">
            <div>
              <label htmlFor="email-provider" className={labelClass}>Gateway gửi email</label>
              <select
                id="email-provider"
                value={provider}
                disabled={!initialData.canManage}
                onChange={(event) => setProvider(event.target.value as EmailProvider)}
                className={inputClass}
              >
                <option value="RESEND">Resend API</option>
                <option value="SMTP">SMTP · Username/Password</option>
              </select>
            </div>

            {provider === "RESEND" ? (
              <div>
                <label htmlFor="resend-api-key" className={labelClass}>Resend API Key *</label>
                <div className="relative">
                  <Key className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
                  <input
                    id="resend-api-key"
                    type="password"
                    disabled={!initialData.canManage}
                    value={apiKey}
                    onChange={(event) => setApiKey(event.target.value)}
                    placeholder={canReuseCredential ? `••••••••${credentialLastFour} (để trống nếu không đổi)` : "Ví dụ khóa API do Resend cung cấp"}
                    className={`${inputClass} pl-9`}
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-5 border-t border-zinc-200 pt-5 dark:border-zinc-800">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="smtp-name" className={labelClass}>Tên cấu hình *</label>
                    <input id="smtp-name" value={smtpName} disabled={!initialData.canManage} onChange={(event) => setSmtpName(event.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <span className={labelClass}>Authenticate with?</span>
                    <label className="flex h-[34px] items-center gap-2 text-xs font-medium text-zinc-800 dark:text-zinc-200">
                      <input type="radio" checked readOnly className="accent-brand-600" />
                      Username
                    </label>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
                  <div>
                    <label htmlFor="smtp-host" className={labelClass}>SMTP Server *</label>
                    <input id="smtp-host" value={smtpHost} disabled={!initialData.canManage} onChange={(event) => setSmtpHost(event.target.value)} placeholder="smtp.gmail.com" className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="smtp-port" className={labelClass}>SMTP Port *</label>
                    <input id="smtp-port" type="number" min="1" max="65535" value={smtpPort} disabled={!initialData.canManage} onChange={(event) => setSmtpPort(event.target.value)} className={inputClass} />
                  </div>
                </div>

                <fieldset>
                  <legend className={labelClass}>Connection Encryption</legend>
                  <div className="flex flex-wrap gap-x-6 gap-y-2">
                    {([
                      ["NONE", "None"],
                      ["STARTTLS", "TLS (STARTTLS)"],
                      ["SSL_TLS", "SSL/TLS"],
                    ] as const).map(([value, label]) => (
                      <label key={value} className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                        <input
                          type="radio"
                          name="smtp-encryption"
                          value={value}
                          checked={smtpEncryption === value}
                          disabled={!initialData.canManage}
                          onChange={() => setSmtpEncryption(value)}
                          className="accent-brand-600"
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </fieldset>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="smtp-username" className={labelClass}>Username *</label>
                    <input id="smtp-username" value={smtpUsername} disabled={!initialData.canManage} onChange={(event) => setSmtpUsername(event.target.value)} autoComplete="username" className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="smtp-password" className={labelClass}>Password *</label>
                    <input
                      id="smtp-password"
                      type="password"
                      value={smtpPassword}
                      disabled={!initialData.canManage}
                      onChange={(event) => setSmtpPassword(event.target.value)}
                      autoComplete="new-password"
                      placeholder={canReuseCredential ? `••••••••${credentialLastFour} (để trống nếu không đổi)` : "Nhập password hoặc app password"}
                      className={inputClass}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="from-email" className={labelClass}>Email người gửi *</label>
                <input id="from-email" type="email" required value={fromEmail} disabled={!initialData.canManage} onChange={(event) => setFromEmail(event.target.value)} className={inputClass} />
              </div>
              <div>
                <label htmlFor="from-name" className={labelClass}>Tên người gửi</label>
                <input id="from-name" value={fromName} disabled={!initialData.canManage} onChange={(event) => setFromName(event.target.value)} className={inputClass} />
              </div>
            </div>

            <div className="flex flex-wrap gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
              <button type="submit" disabled={isSaving || !initialData.canManage} className={erpButtonClass("primary", "md")}>
                {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Lưu cấu hình
              </button>
              {provider === "SMTP" && (
                <button type="button" onClick={handleVerifySmtp} disabled={isVerifying || !initialData.canManage} className={erpButtonClass("secondary", "md")}>
                  {isVerifying ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                  Kiểm tra kết nối
                </button>
              )}
            </div>
          </form>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-950">
          <h3 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-900 dark:text-zinc-100">
            <Send className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
            Gửi email kiểm tra
          </h3>
          <form onSubmit={handleTestSend} className="space-y-3">
            <div>
              <label htmlFor="test-email" className={labelClass}>Email người nhận</label>
              <input id="test-email" type="email" required value={testEmail} disabled={!initialData.canManage} onChange={(event) => setTestEmail(event.target.value)} placeholder="recipient@example.com" className={inputClass} />
            </div>
            <button type="submit" disabled={isTesting || !isConfigured || provider !== savedProvider || !initialData.canManage} className={erpButtonClass("secondary", "md", "w-full")}>
              {isTesting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Gửi kiểm tra
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
