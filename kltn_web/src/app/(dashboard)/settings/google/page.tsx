import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { AppError } from "@/lib/errors";
import { getGoogleOAuthRedirectUri } from "@/modules/google/oauth";
import { getGoogleIntegrationOverview } from "@/modules/google/settings-actions";
import { GoogleOAuthConfigurator } from "./GoogleOAuthConfigurator";

export const metadata: Metadata = {
  title: "Tích hợp Google | KLTN ERP/CRM",
  description: "Giao diện cấu hình Google OAuth và Google Meet.",
};

export default async function GoogleIntegrationPage() {
  let pageData: {
    overview: Awaited<ReturnType<typeof getGoogleIntegrationOverview>>;
    redirectUri: string;
  } | null = null;
  let loadError: unknown;

  try {
    const overview = await getGoogleIntegrationOverview();
    const requestHeaders = await headers();
    const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
    const protocol = requestHeaders.get("x-forwarded-proto") ?? "http";
    const requestUrl = host ? `${protocol}://${host}/settings/google` : undefined;
    const redirectUri = getGoogleOAuthRedirectUri(requestUrl);
    pageData = { overview, redirectUri };
  } catch (error) {
    loadError = error;
  }

  if (!pageData) {
    const message = loadError instanceof AppError
      ? loadError.userMessage
      : "Không thể tải cấu hình Google. Nếu vừa cập nhật database, hãy khởi động lại máy chủ phát triển rồi thử lại.";

    return (
      <div className="mx-auto flex min-h-[360px] w-full max-w-3xl items-center justify-center">
        <div className="w-full rounded-lg border border-amber-200 bg-white p-6 text-center dark:border-amber-900 dark:bg-zinc-950">
          <AlertTriangle className="mx-auto h-8 w-8 text-amber-600" aria-hidden="true" />
          <h1 className="mt-3 text-lg font-bold text-zinc-950 dark:text-zinc-50">
            Không thể mở cấu hình Google
          </h1>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-zinc-600 dark:text-zinc-400">
            {message}
          </p>
          <Link
            href="/settings/google"
            className="mt-5 inline-flex h-9 items-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Thử lại
          </Link>
        </div>
      </div>
    );
  }

  return (
    <GoogleOAuthConfigurator
      initialOverview={pageData.overview}
      redirectUri={pageData.redirectUri}
    />
  );
}
