import { prisma } from "@/lib/db";
import { decryptAiSecret, encryptAiSecret } from "./crypto";
import { normalizeOllamaEndpoint } from "./ollama-endpoint";
import {
  AI_PROVIDER_CATALOG,
  AI_PROVIDER_NAMES,
  isAiProviderName,
  type AiChatProviderOption,
  type AiProviderName,
} from "./provider-catalog";

export type { AiProviderName } from "./provider-catalog";

export type AiProviderSettings = {
  activeProvider: AiProviderName;
  enabledProviders: AiProviderName[];
  openAiModel: string;
  geminiModel: string;
  groqModel: string;
  openRouterModel: string;
  ollamaModel: string;
  ollamaEndpoint: string;
  openAiKeyLastFour: string | null;
  geminiKeyLastFour: string | null;
  groqKeyLastFour: string | null;
  openRouterKeyLastFour: string | null;
};

export type PublicAiProviderSettings = AiProviderSettings & {
  openAiConfigured: boolean;
  geminiConfigured: boolean;
  groqConfigured: boolean;
  openRouterConfigured: boolean;
  ollamaConfigured: boolean;
  encryptionConfigured: boolean;
};

const CONFIG_KEY = "ai.provider.config";
const OPENAI_KEY = "ai.provider.openai.secret";
const GEMINI_KEY = "ai.provider.gemini.secret";
const GROQ_KEY = "ai.provider.groq.secret";
const OPENROUTER_KEY = "ai.provider.openrouter.secret";

export const DEFAULT_AI_PROVIDER_SETTINGS: AiProviderSettings = {
  activeProvider: "OPENAI",
  enabledProviders: ["OPENAI"],
  openAiModel: "gpt-5.6-luna",
  geminiModel: "gemini-2.5-flash",
  groqModel: "openai/gpt-oss-120b",
  openRouterModel: "thinkingmachines/inkling-small:free",
  ollamaModel: "kltn-ai",
  ollamaEndpoint: "http://127.0.0.1:11434",
  openAiKeyLastFour: null,
  geminiKeyLastFour: null,
  groqKeyLastFour: null,
  openRouterKeyLastFour: null,
};

function parseStoredConfig(value?: string): AiProviderSettings {
  if (!value) return DEFAULT_AI_PROVIDER_SETTINGS;
  try {
    const parsed = JSON.parse(value) as Partial<AiProviderSettings>;
    const activeProvider: AiProviderName = parsed.activeProvider === "OLLAMA"
      ? "OLLAMA"
      : parsed.activeProvider === "GROQ"
        ? "GROQ"
        : parsed.activeProvider === "GEMINI"
          ? "GEMINI"
          : parsed.activeProvider === "OPENROUTER"
            ? "OPENROUTER"
            : "OPENAI";
    const storedEnabledProviders = Array.isArray(parsed.enabledProviders)
      ? parsed.enabledProviders.filter(isAiProviderName)
      : [];
    const enabledProviders: AiProviderName[] = storedEnabledProviders.length > 0
      ? [...new Set(storedEnabledProviders)]
      : [activeProvider];
    if (!enabledProviders.includes(activeProvider)) enabledProviders.unshift(activeProvider);

    return {
      activeProvider,
      enabledProviders,
      openAiModel: parsed.openAiModel?.trim() || DEFAULT_AI_PROVIDER_SETTINGS.openAiModel,
      geminiModel: parsed.geminiModel?.trim() || DEFAULT_AI_PROVIDER_SETTINGS.geminiModel,
      groqModel: parsed.groqModel?.trim() || DEFAULT_AI_PROVIDER_SETTINGS.groqModel,
      openRouterModel: parsed.openRouterModel?.trim() || DEFAULT_AI_PROVIDER_SETTINGS.openRouterModel,
      ollamaModel: parsed.ollamaModel?.trim() || DEFAULT_AI_PROVIDER_SETTINGS.ollamaModel,
      ollamaEndpoint: normalizeOllamaEndpoint(
        parsed.ollamaEndpoint?.trim() || DEFAULT_AI_PROVIDER_SETTINGS.ollamaEndpoint,
      ),
      openAiKeyLastFour: parsed.openAiKeyLastFour ?? null,
      geminiKeyLastFour: parsed.geminiKeyLastFour ?? null,
      groqKeyLastFour: parsed.groqKeyLastFour ?? null,
      openRouterKeyLastFour: parsed.openRouterKeyLastFour ?? null,
    };
  } catch {
    return DEFAULT_AI_PROVIDER_SETTINGS;
  }
}

export async function getAiProviderSettings(): Promise<PublicAiProviderSettings> {
  const rows = await prisma.systemSetting.findMany({
    where: { key: { in: [CONFIG_KEY, OPENAI_KEY, GEMINI_KEY, GROQ_KEY, OPENROUTER_KEY] } },
    select: { key: true, value: true },
  });
  const values = new Map(rows.map((row) => [row.key, row.value]));
  const config = parseStoredConfig(values.get(CONFIG_KEY));

  return {
    ...config,
    openAiConfigured: values.has(OPENAI_KEY),
    geminiConfigured: values.has(GEMINI_KEY),
    groqConfigured: values.has(GROQ_KEY),
    openRouterConfigured: values.has(OPENROUTER_KEY),
    ollamaConfigured: true,
    encryptionConfigured: Boolean(process.env.AI_SETTINGS_ENCRYPTION_KEY),
  };
}

export async function saveAiProviderSettings(input: {
  activeProvider: AiProviderName;
  enabledProviders: AiProviderName[];
  openAiModel: string;
  geminiModel: string;
  groqModel: string;
  openRouterModel?: string;
  ollamaModel?: string;
  ollamaEndpoint?: string;
  openAiApiKey?: string;
  geminiApiKey?: string;
  groqApiKey?: string;
  openRouterApiKey?: string;
}): Promise<PublicAiProviderSettings> {
  const current = await getAiProviderSettings();
  const config: AiProviderSettings = {
    activeProvider: input.activeProvider,
    enabledProviders: [...new Set(input.enabledProviders)],
    openAiModel: input.openAiModel,
    geminiModel: input.geminiModel,
    groqModel: input.groqModel,
    openRouterModel: input.openRouterModel?.trim() || current.openRouterModel || DEFAULT_AI_PROVIDER_SETTINGS.openRouterModel,
    ollamaModel: input.ollamaModel?.trim() || current.ollamaModel || DEFAULT_AI_PROVIDER_SETTINGS.ollamaModel,
    ollamaEndpoint: normalizeOllamaEndpoint(
      input.ollamaEndpoint?.trim() || current.ollamaEndpoint || DEFAULT_AI_PROVIDER_SETTINGS.ollamaEndpoint,
    ),
    openAiKeyLastFour: input.openAiApiKey ? input.openAiApiKey.slice(-4) : current.openAiKeyLastFour,
    geminiKeyLastFour: input.geminiApiKey ? input.geminiApiKey.slice(-4) : current.geminiKeyLastFour,
    groqKeyLastFour: input.groqApiKey ? input.groqApiKey.slice(-4) : current.groqKeyLastFour,
    openRouterKeyLastFour: input.openRouterApiKey ? input.openRouterApiKey.slice(-4) : current.openRouterKeyLastFour,
  };

  await prisma.$transaction(async (tx) => {
    await tx.systemSetting.upsert({
      where: { key: CONFIG_KEY },
      create: { key: CONFIG_KEY, value: JSON.stringify(config) },
      update: { value: JSON.stringify(config) },
    });

    if (input.openAiApiKey) {
      const encrypted = encryptAiSecret(input.openAiApiKey);
      await tx.systemSetting.upsert({
        where: { key: OPENAI_KEY },
        create: { key: OPENAI_KEY, value: encrypted },
        update: { value: encrypted },
      });
    }

    if (input.geminiApiKey) {
      const encrypted = encryptAiSecret(input.geminiApiKey);
      await tx.systemSetting.upsert({
        where: { key: GEMINI_KEY },
        create: { key: GEMINI_KEY, value: encrypted },
        update: { value: encrypted },
      });
    }

    if (input.groqApiKey) {
      const encrypted = encryptAiSecret(input.groqApiKey);
      await tx.systemSetting.upsert({
        where: { key: GROQ_KEY },
        create: { key: GROQ_KEY, value: encrypted },
        update: { value: encrypted },
      });
    }

    if (input.openRouterApiKey) {
      const encrypted = encryptAiSecret(input.openRouterApiKey);
      await tx.systemSetting.upsert({
        where: { key: OPENROUTER_KEY },
        create: { key: OPENROUTER_KEY, value: encrypted },
        update: { value: encrypted },
      });
    }
  });

  return getAiProviderSettings();
}

export async function getEnabledAiChatProviders(): Promise<{
  defaultProvider: AiProviderName | null;
  providers: AiChatProviderOption[];
}> {
  const settings = await getAiProviderSettings();
  const configured: Record<AiProviderName, boolean> = {
    OLLAMA: settings.ollamaConfigured,
    GROQ: settings.groqConfigured,
    OPENROUTER: settings.openRouterConfigured,
    GEMINI: settings.geminiConfigured,
    OPENAI: settings.openAiConfigured,
  };
  const models: Record<AiProviderName, string> = {
    OLLAMA: settings.ollamaModel,
    GROQ: settings.groqModel,
    OPENROUTER: settings.openRouterModel,
    GEMINI: settings.geminiModel,
    OPENAI: settings.openAiModel,
  };
  const providers = AI_PROVIDER_NAMES
    .filter((provider) => settings.enabledProviders.includes(provider) && configured[provider])
    .map((provider) => ({
      provider,
      model: models[provider],
      ...AI_PROVIDER_CATALOG[provider],
    }));
  const defaultProvider = providers.some((item) => item.provider === settings.activeProvider)
    ? settings.activeProvider
    : providers[0]?.provider ?? null;
  return { defaultProvider, providers };
}

function resolveSecretKey(provider: AiProviderName): string {
  if (provider === "GROQ") return GROQ_KEY;
  if (provider === "GEMINI") return GEMINI_KEY;
  if (provider === "OPENROUTER") return OPENROUTER_KEY;
  return OPENAI_KEY;
}

function resolveModel(provider: AiProviderName, settings: AiProviderSettings): string {
  if (provider === "OLLAMA") return settings.ollamaModel;
  if (provider === "GROQ") return settings.groqModel;
  if (provider === "GEMINI") return settings.geminiModel;
  if (provider === "OPENROUTER") return settings.openRouterModel;
  return settings.openAiModel;
}

export async function getActiveAiProviderSecret(): Promise<{
  provider: AiProviderName;
  model: string;
  apiKey: string;
  endpoint?: string;
} | null> {
  const settings = await getAiProviderSettings();
  if (settings.activeProvider === "OLLAMA") {
    return {
      provider: "OLLAMA",
      model: resolveModel("OLLAMA", settings),
      apiKey: "ollama",
      endpoint: settings.ollamaEndpoint,
    };
  }

  const secretKey = resolveSecretKey(settings.activeProvider);
  const row = await prisma.systemSetting.findUnique({ where: { key: secretKey }, select: { value: true } });
  if (!row) return null;

  return {
    provider: settings.activeProvider,
    model: resolveModel(settings.activeProvider, settings),
    apiKey: decryptAiSecret(row.value),
  };
}

export async function getAiProviderSecret(provider: AiProviderName): Promise<{
  provider: AiProviderName;
  model: string;
  apiKey: string;
  endpoint?: string;
} | null> {
  const settings = await getAiProviderSettings();
  if (provider === "OLLAMA") {
    return {
      provider: "OLLAMA",
      model: resolveModel("OLLAMA", settings),
      apiKey: "ollama",
      endpoint: settings.ollamaEndpoint,
    };
  }

  const secretKey = resolveSecretKey(provider);
  const row = await prisma.systemSetting.findUnique({ where: { key: secretKey }, select: { value: true } });
  if (!row) return null;

  return {
    provider,
    model: resolveModel(provider, settings),
    apiKey: decryptAiSecret(row.value),
  };
}
