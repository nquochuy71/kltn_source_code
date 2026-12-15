"use server";

import { z } from "zod";
import { getActor } from "@/lib/actor";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { AppError, ForbiddenError, toUserMessage, ValidationError } from "@/lib/errors";
import { hasEffectivePermission } from "@/lib/rbac";
import { testConfiguredAiProvider } from "./provider";
import { normalizeOllamaEndpoint } from "./ollama-endpoint";
import { AI_PROVIDER_NAMES, type AiProviderName } from "./provider-catalog";
import {
  getAiProviderSettings,
  saveAiProviderSettings,
  type PublicAiProviderSettings,
} from "./settings";

const ModelNameSchema = z.string().trim().min(1).max(120).regex(
  /^[a-zA-Z0-9._:/-]+$/,
  "Tên model chỉ được chứa chữ, số và các ký tự . _ : / -",
);

const SaveAiSettingsSchema = z.object({
  activeProvider: z.enum(AI_PROVIDER_NAMES),
  enabledProviders: z.array(z.enum(AI_PROVIDER_NAMES)).min(1, "Cần bật ít nhất một nhà cung cấp AI."),
  openAiModel: ModelNameSchema,
  geminiModel: ModelNameSchema,
  groqModel: ModelNameSchema,
  openRouterModel: ModelNameSchema.optional(),
  ollamaModel: ModelNameSchema.optional(),
  ollamaEndpoint: z.string().trim().max(500).superRefine((value, context) => {
    try {
      normalizeOllamaEndpoint(value);
    } catch (error) {
      context.addIssue({
        code: "custom",
        message: error instanceof Error ? error.message : "Ollama endpoint khong hop le.",
      });
    }
  }).optional(),
  openAiApiKey: z.string().trim().max(500).optional(),
  geminiApiKey: z.string().trim().max(500).optional(),
  groqApiKey: z.string().trim().max(500).optional(),
  openRouterApiKey: z.string().trim().max(500).optional(),
});

const TestProviderSchema = z.object({
  provider: z.enum(AI_PROVIDER_NAMES),
  model: ModelNameSchema.optional(),
  apiKey: z.string().trim().max(500).optional(),
  endpoint: z.string().trim().max(500).optional(),
}).superRefine((value, context) => {
  if (value.provider !== "OLLAMA" || !value.endpoint) return;
  try {
    normalizeOllamaEndpoint(value.endpoint);
  } catch (error) {
    context.addIssue({
      code: "custom",
      message: error instanceof Error ? error.message : "Ollama endpoint khong hop le.",
    });
  }
});

type SettingsResult =
  | { success: true; data: PublicAiProviderSettings; message?: string }
  | { success: false; error: string };

async function requireAiConfigurator() {
  const actor = await getActor();
  if (!actor) throw new ForbiddenError("Vui lòng đăng nhập để cấu hình Trợ lý AI.");

  const user = await prisma.user.findFirst({
    where: { id: actor.userId, active: true, deletedAt: null },
    select: { id: true, role: true },
  });
  if (!user) throw new ForbiddenError("Tài khoản không còn hoạt động.");

  const canConfigure = user.role === "CEO"
    || await hasEffectivePermission(user.id, "ai.configure", user.role);
  if (!canConfigure) throw new ForbiddenError("Bạn không có quyền cấu hình nhà cung cấp AI.");
  return user;
}

export async function getAiProviderSettingsAction(): Promise<SettingsResult> {
  try {
    await requireAiConfigurator();
    return { success: true, data: await getAiProviderSettings() };
  } catch (error) {
    return { success: false, error: toUserMessage(error) };
  }
}

export async function saveAiProviderSettingsAction(input: unknown): Promise<SettingsResult> {
  try {
    const user = await requireAiConfigurator();
    const parsed = SaveAiSettingsSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? "Cấu hình AI không hợp lệ.");
    }
    const enabledProviders = [...new Set(parsed.data.enabledProviders)];
    if (!enabledProviders.includes(parsed.data.activeProvider)) {
      throw new ValidationError("Nhà cung cấp mặc định phải đang được bật.");
    }
    const current = await getAiProviderSettings();
    const configuredOrDraft: Record<AiProviderName, boolean> = {
      OLLAMA: true,
      GROQ: current.groqConfigured || Boolean(parsed.data.groqApiKey),
      OPENROUTER: current.openRouterConfigured || Boolean(parsed.data.openRouterApiKey),
      GEMINI: current.geminiConfigured || Boolean(parsed.data.geminiApiKey),
      OPENAI: current.openAiConfigured || Boolean(parsed.data.openAiApiKey),
    };
    const unavailableProvider = enabledProviders.find((provider) => !configuredOrDraft[provider]);
    if (unavailableProvider) {
      throw new ValidationError("Chỉ có thể bật nhà cung cấp đã được cấu hình API key hoặc endpoint.");
    }

    const data = await saveAiProviderSettings({
      ...parsed.data,
      enabledProviders,
      openAiApiKey: parsed.data.openAiApiKey || undefined,
      geminiApiKey: parsed.data.geminiApiKey || undefined,
      groqApiKey: parsed.data.groqApiKey || undefined,
      openRouterApiKey: parsed.data.openRouterApiKey || undefined,
    });
    await audit({
      userId: user.id,
      action: "ai.settings.update",
      entityType: "SystemSetting",
      entityId: "ai.provider.config",
      detail: JSON.stringify({
        activeProvider: data.activeProvider,
        enabledProviders: data.enabledProviders,
        openAiModel: data.openAiModel,
        geminiModel: data.geminiModel,
        groqModel: data.groqModel,
        openRouterModel: data.openRouterModel,
        ollamaModel: data.ollamaModel,
        ollamaEndpoint: data.ollamaEndpoint,
        openAiKeyUpdated: Boolean(parsed.data.openAiApiKey),
        geminiKeyUpdated: Boolean(parsed.data.geminiApiKey),
        groqKeyUpdated: Boolean(parsed.data.groqApiKey),
        openRouterKeyUpdated: Boolean(parsed.data.openRouterApiKey),
      }),
    });

    return { success: true, data, message: "Đã lưu cấu hình nhà cung cấp AI." };
  } catch (error) {
    const message = error instanceof AppError ? error.userMessage : toUserMessage(error);
    return { success: false, error: message };
  }
}

export async function testAiProviderConnectionAction(input: unknown): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const user = await requireAiConfigurator();
    const parsed = TestProviderSchema.safeParse(input);
    if (!parsed.success) throw new ValidationError("Nhà cung cấp AI không hợp lệ.");

    await testConfiguredAiProvider(parsed.data.provider as AiProviderName, {
      model: parsed.data.model,
      apiKey: parsed.data.apiKey || undefined,
      endpoint: parsed.data.endpoint,
    });
    await audit({
      userId: user.id,
      action: "ai.provider.test",
      entityType: "SystemSetting",
      entityId: parsed.data.provider,
      detail: JSON.stringify({ provider: parsed.data.provider, success: true }),
    });
    const label = parsed.data.provider === "OPENAI"
      ? "OpenAI"
      : parsed.data.provider === "GEMINI"
        ? "Gemini"
        : parsed.data.provider === "GROQ"
          ? "Groq"
          : parsed.data.provider === "OPENROUTER"
            ? "Inkling Small"
            : "Ollama Local";
    return { success: true, message: `Kết nối ${label} thành công.` };
  } catch (error) {
    const message = error instanceof AppError ? error.userMessage : toUserMessage(error);
    return { success: false, error: message };
  }
}
