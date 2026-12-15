import { Settings2 } from "lucide-react";
import { AiProviderSettingsForm } from "@/modules/ai/components/AiProviderSettingsForm";
import { getAiProviderSettingsAction } from "@/modules/ai/settings-actions";

export default async function AiSettingsPage() {
  const result = await getAiProviderSettingsAction();

  if (!result.success) {
    return (
      <div role="alert" className="mx-auto max-w-3xl rounded-lg border border-red-200 bg-red-50 p-5 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
        {result.error}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5">
      <header>
        <div className="mb-2 inline-flex items-center gap-2 text-sm font-semibold text-brand-700 dark:text-brand-300">
          <Settings2 className="h-4 w-4" aria-hidden="true" />
          Cấu hình Trợ lý AI
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">Nhà cung cấp & API Key</h1>
      </header>
      <AiProviderSettingsForm initialSettings={result.data} />
    </div>
  );
}
