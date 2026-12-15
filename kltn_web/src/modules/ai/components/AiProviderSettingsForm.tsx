"use client";

import { useState, type FormEvent } from "react";
import {
  Bot,
  Check,
  CheckCircle2,
  Circle,
  Cloud,
  Globe,
  HardDrive,
  KeyRound,
  Loader2,
  Save,
  TestTube2,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import {
  saveAiProviderSettingsAction,
  testAiProviderConnectionAction,
} from "../settings-actions";
import {
  AI_PROVIDER_CATALOG,
  AI_PROVIDER_NAMES,
  type AiProviderName,
} from "../provider-catalog";
import type { PublicAiProviderSettings } from "../settings";
import {
  AI_PROVIDER_OPTIONS_UPDATED_EVENT,
  invalidateAiChatProvidersCache,
} from "../chat-client";

type Props = {
  initialSettings: PublicAiProviderSettings;
};

type ProviderFormConfig = {
  placeholderModel: string;
  modelSuggestions?: string[];
  helperText?: string;
};

const PROVIDER_FORM_CONFIG: Record<AiProviderName, ProviderFormConfig> = {
  OLLAMA: {
    placeholderModel: "kltn-ai",
    modelSuggestions: ["kltn-ai", "qwen2.5:7b", "qwen2.5-coder:7b", "qwen2.5:3b"],
    helperText: "Endpoint Ollama nội bộ. Hãy kiểm tra kết nối trước khi bật cho người dùng.",
  },
  GROQ: {
    placeholderModel: "openai/gpt-oss-120b",
    modelSuggestions: ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"],
  },
  OPENROUTER: {
    placeholderModel: "thinkingmachines/inkling-small:free",
    modelSuggestions: [
      "thinkingmachines/inkling-small:free",
      "deepseek/deepseek-r1:free",
      "meta-llama/llama-3.3-70b-instruct:free",
    ],
    helperText: "API key OpenRouter thường bắt đầu bằng sk-or-v1-.",
  },
  GEMINI: { placeholderModel: "gemini-2.5-flash" },
  OPENAI: { placeholderModel: "gpt-5.6-luna" },
};

function ProviderIcon({ provider, className = "h-4 w-4" }: { provider: AiProviderName; className?: string }) {
  if (provider === "OLLAMA") return <HardDrive className={className} aria-hidden="true" />;
  if (provider === "GROQ") return <Zap className={className} aria-hidden="true" />;
  if (provider === "OPENROUTER") return <Bot className={className} aria-hidden="true" />;
  return <Cloud className={className} aria-hidden="true" />;
}

function isProviderConfigured(settings: PublicAiProviderSettings, provider: AiProviderName): boolean {
  if (provider === "OLLAMA") return settings.ollamaConfigured;
  if (provider === "GROQ") return settings.groqConfigured;
  if (provider === "OPENROUTER") return settings.openRouterConfigured;
  if (provider === "GEMINI") return settings.geminiConfigured;
  return settings.openAiConfigured;
}

type ProviderEditorProps = {
  provider: AiProviderName;
  model: string;
  setModel: (value: string) => void;
  apiKey: string;
  setApiKey: (value: string) => void;
  endpoint: string;
  setEndpoint: (value: string) => void;
  configured: boolean;
  lastFour: string | null;
  enabled: boolean;
  isDefault: boolean;
  testing: boolean;
  onSetDefault: () => void;
  onTest: () => void;
};

function ProviderEditor(props: ProviderEditorProps) {
  const info = AI_PROVIDER_CATALOG[props.provider];
  const formConfig = PROVIDER_FORM_CONFIG[props.provider];
  const isLocal = props.provider === "OLLAMA";
  const idPrefix = `provider-${props.provider.toLowerCase()}`;

  return (
    <section className="rounded-lg border border-zinc-200 bg-white p-5  dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div className="flex items-start gap-3">
          <span className="rounded-lg bg-brand-50 p-2 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300">
            <ProviderIcon provider={props.provider} className="h-5 w-5" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold text-zinc-950 dark:text-zinc-50">{info.name}</h2>
              <span className="rounded-md bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-700 dark:bg-brand-950/40 dark:text-brand-300">
                {info.badge}
              </span>
            </div>
            <p className="mt-1 max-w-xl text-xs leading-5 text-zinc-500">{info.recommendation}</p>
          </div>
        </div>
        <span className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium ${
          props.configured
            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300"
            : "bg-zinc-100 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400"
        }`}>
          {props.configured && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
          {props.configured ? "Đã cấu hình" : "Chưa cấu hình"}
        </span>
      </div>

      <div className="mt-5 space-y-4">
        <div>
          <label htmlFor={`${idPrefix}-model`} className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Model
          </label>
          <input
            id={`${idPrefix}-model`}
            list={`${idPrefix}-models`}
            value={props.model}
            placeholder={formConfig.placeholderModel}
            onChange={(event) => props.setModel(event.target.value)}
            className="h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-900 outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          {formConfig.modelSuggestions && (
            <datalist id={`${idPrefix}-models`}>
              {formConfig.modelSuggestions.map((model) => <option key={model} value={model} />)}
            </datalist>
          )}
        </div>

        {isLocal ? (
          <div>
            <label htmlFor={`${idPrefix}-endpoint`} className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Địa chỉ endpoint
            </label>
            <div className="relative">
              <Globe className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" aria-hidden="true" />
              <input
                id={`${idPrefix}-endpoint`}
                type="url"
                value={props.endpoint}
                onChange={(event) => props.setEndpoint(event.target.value)}
                placeholder="http://127.0.0.1:11434"
                className="h-10 w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-3 text-sm text-zinc-900 outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              />
            </div>
          </div>
        ) : (
          <div>
            <label htmlFor={`${idPrefix}-key`} className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300">
              API key
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" aria-hidden="true" />
              <input
                id={`${idPrefix}-key`}
                type="password"
                value={props.apiKey}
                onChange={(event) => props.setApiKey(event.target.value)}
                autoComplete="new-password"
                placeholder={props.configured ? `Đã lưu ••••${props.lastFour ?? ""} — để trống nếu giữ nguyên` : "Nhập API key"}
                className="h-10 w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-3 text-sm text-zinc-900 outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              />
            </div>
          </div>
        )}

        {formConfig.helperText && <p className="text-xs text-zinc-500">{formConfig.helperText}</p>}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
          <label className={`inline-flex items-center gap-2 text-sm ${props.enabled ? "cursor-pointer" : "cursor-not-allowed text-zinc-400"}`}>
            <input
              type="radio"
              name="defaultProvider"
              checked={props.isDefault}
              disabled={!props.enabled}
              onChange={props.onSetDefault}
              className="h-4 w-4 accent-brand-600"
            />
            Dùng làm model mặc định
          </label>
          <button
            type="button"
            onClick={props.onTest}
            disabled={props.testing || (!isLocal && !props.configured && !props.apiKey)}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-300 px-3 text-sm font-semibold text-zinc-700 transition hover:border-brand-400 hover:text-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
          >
            {props.testing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <TestTube2 className="h-4 w-4" aria-hidden="true" />}
            Kiểm tra kết nối
          </button>
        </div>
      </div>
    </section>
  );
}

export function AiProviderSettingsForm({ initialSettings }: Props) {
  const [settings, setSettings] = useState(initialSettings);
  const [selectedProvider, setSelectedProvider] = useState<AiProviderName>(initialSettings.activeProvider);
  const [activeProvider, setActiveProvider] = useState<AiProviderName>(initialSettings.activeProvider);
  const [enabledProviders, setEnabledProviders] = useState<AiProviderName[]>(initialSettings.enabledProviders);
  const [models, setModels] = useState<Record<AiProviderName, string>>({
    OLLAMA: initialSettings.ollamaModel || "kltn-ai",
    GROQ: initialSettings.groqModel,
    OPENROUTER: initialSettings.openRouterModel,
    GEMINI: initialSettings.geminiModel,
    OPENAI: initialSettings.openAiModel,
  });
  const [apiKeys, setApiKeys] = useState<Record<Exclude<AiProviderName, "OLLAMA">, string>>({
    GROQ: "",
    OPENROUTER: "",
    GEMINI: "",
    OPENAI: "",
  });
  const [ollamaEndpoint, setOllamaEndpoint] = useState(initialSettings.ollamaEndpoint || "http://127.0.0.1:11434");
  const [isSaving, setIsSaving] = useState(false);
  const [testingProvider, setTestingProvider] = useState<AiProviderName | null>(null);

  function setModel(provider: AiProviderName, value: string) {
    setModels((current) => ({ ...current, [provider]: value }));
  }

  function setApiKey(provider: Exclude<AiProviderName, "OLLAMA">, value: string) {
    setApiKeys((current) => ({ ...current, [provider]: value }));
  }

  function hasDraftConfiguration(provider: AiProviderName): boolean {
    return provider === "OLLAMA"
      || isProviderConfigured(settings, provider)
      || Boolean(apiKeys[provider as Exclude<AiProviderName, "OLLAMA">]);
  }

  function toggleProvider(provider: AiProviderName) {
    const isEnabled = enabledProviders.includes(provider);
    if (!isEnabled && !hasDraftConfiguration(provider)) {
      setSelectedProvider(provider);
      toast.error("Hãy nhập API key và kiểm tra kết nối trước khi bật nhà cung cấp này.");
      return;
    }
    if (isEnabled && enabledProviders.length === 1) {
      toast.error("Cần giữ ít nhất một nhà cung cấp AI đang bật.");
      return;
    }
    const next = isEnabled
      ? enabledProviders.filter((item) => item !== provider)
      : [...enabledProviders, provider];
    setEnabledProviders(next);
    if (isEnabled && activeProvider === provider && next[0]) setActiveProvider(next[0]);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    const result = await saveAiProviderSettingsAction({
      activeProvider,
      enabledProviders,
      openAiModel: models.OPENAI,
      geminiModel: models.GEMINI,
      groqModel: models.GROQ,
      openRouterModel: models.OPENROUTER,
      ollamaModel: models.OLLAMA,
      ollamaEndpoint,
      openAiApiKey: apiKeys.OPENAI,
      geminiApiKey: apiKeys.GEMINI,
      groqApiKey: apiKeys.GROQ,
      openRouterApiKey: apiKeys.OPENROUTER,
    });
    setIsSaving(false);
    if (!result.success) {
      toast.error(result.error);
      return;
    }
    setSettings(result.data);
    setEnabledProviders(result.data.enabledProviders);
    setApiKeys({ GROQ: "", OPENROUTER: "", GEMINI: "", OPENAI: "" });
    invalidateAiChatProvidersCache();
    window.dispatchEvent(new Event(AI_PROVIDER_OPTIONS_UPDATED_EVENT));
    toast.success(result.message ?? "Đã lưu cấu hình AI.");
  }

  async function testProvider(provider: AiProviderName) {
    setTestingProvider(provider);
    const result = await testAiProviderConnectionAction(provider === "OLLAMA"
      ? { provider, model: models[provider], endpoint: ollamaEndpoint }
      : { provider, model: models[provider], apiKey: apiKeys[provider] });
    setTestingProvider(null);
    if (result.success) toast.success(result.message);
    else toast.error(result.error ?? "Không thể kết nối nhà cung cấp AI.");
  }

  const selectedConfigured = isProviderConfigured(settings, selectedProvider);
  const selectedLastFour = selectedProvider === "GROQ"
    ? settings.groqKeyLastFour
    : selectedProvider === "OPENROUTER"
      ? settings.openRouterKeyLastFour
      : selectedProvider === "GEMINI"
        ? settings.geminiKeyLastFour
        : selectedProvider === "OPENAI"
          ? settings.openAiKeyLastFour
          : null;

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {!settings.encryptionConfigured && (
        <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          Chưa có <code className="font-semibold">AI_SETTINGS_ENCRYPTION_KEY</code> trong <code>.env</code>. Hãy cấu hình khóa này trước khi lưu API key đám mây.
        </div>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <section className="overflow-hidden rounded-lg border border-zinc-200 bg-white  dark:border-zinc-800 dark:bg-zinc-950">
          <div className="border-b border-zinc-200 p-4 dark:border-zinc-800">
            <h2 className="font-semibold text-zinc-950 dark:text-zinc-50">Danh sách nhà cung cấp</h2>
          </div>
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {AI_PROVIDER_NAMES.map((provider) => {
              const info = AI_PROVIDER_CATALOG[provider];
              const enabled = enabledProviders.includes(provider);
              const configured = isProviderConfigured(settings, provider);
              const selected = selectedProvider === provider;
              return (
                <div key={provider} className={`flex items-center gap-2 p-2 ${selected ? "bg-brand-50/70 dark:bg-brand-950/20" : ""}`}>
                  <button
                    type="button"
                    onClick={() => setSelectedProvider(provider)}
                    aria-current={selected ? "true" : undefined}
                    className="min-w-0 flex-1 rounded-lg px-2 py-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  >
                    <span className="flex items-center gap-2">
                      <ProviderIcon provider={provider} className={`h-4 w-4 ${enabled ? "text-brand-600" : "text-zinc-400"}`} />
                      <span className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">{info.name}</span>
                      {activeProvider === provider && (
                        <span className="rounded-md bg-brand-100 px-1.5 py-0.5 text-[9px] font-semibold text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">Mặc định</span>
                      )}
                    </span>
                    <span className="mt-1 block line-clamp-2 text-[11px] leading-4 text-zinc-500">{info.recommendation}</span>
                    <span className="mt-1 inline-flex items-center gap-1 text-[10px] text-zinc-400">
                      {configured ? <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> : <Circle className="h-3 w-3" aria-hidden="true" />}
                      {configured ? "Đã cấu hình" : "Chưa cấu hình"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleProvider(provider)}
                    aria-pressed={enabled}
                    aria-label={`${enabled ? "Tắt" : "Bật"} ${info.name}`}
                    className={`relative h-6 w-11 shrink-0 rounded-full transition focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 dark:focus:ring-offset-zinc-950 ${
                      enabled ? "bg-brand-600" : "bg-zinc-300 dark:bg-zinc-700"
                    }`}
                  >
                    <span className={`absolute top-1 flex h-4 w-4 items-center justify-center rounded-full bg-white text-brand-600 shadow transition ${enabled ? "left-6" : "left-1"}`}>
                      {enabled && <Check className="h-3 w-3" aria-hidden="true" />}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        <ProviderEditor
          provider={selectedProvider}
          model={models[selectedProvider]}
          setModel={(value) => setModel(selectedProvider, value)}
          apiKey={selectedProvider === "OLLAMA" ? "" : apiKeys[selectedProvider]}
          setApiKey={(value) => selectedProvider !== "OLLAMA" && setApiKey(selectedProvider, value)}
          endpoint={ollamaEndpoint}
          setEndpoint={setOllamaEndpoint}
          configured={selectedConfigured}
          lastFour={selectedLastFour}
          enabled={enabledProviders.includes(selectedProvider)}
          isDefault={activeProvider === selectedProvider}
          testing={testingProvider === selectedProvider}
          onSetDefault={() => setActiveProvider(selectedProvider)}
          onTest={() => void testProvider(selectedProvider)}
        />
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:focus:ring-offset-zinc-950"
        >
          {isSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}
          Lưu cấu hình
        </button>
      </div>
    </form>
  );
}
