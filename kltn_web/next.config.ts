import type { NextConfig } from "next";
import { aiDocumentRuntimeGlobs } from "./scripts/ai-document-runtime.mjs";

// The executable .mjs child is outside Next's module graph. Include its complete
// runtime dependency closure (and local WASM/language/native assets) explicitly.
const aiDocumentWorkerTracing = aiDocumentRuntimeGlobs();

const nextConfig: NextConfig = {
  async redirects() {
    return [{ source: "/company", destination: "/settings/company", permanent: false }];
  },
  async headers() {
    return [{ source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-store, max-age=0" }, { key: "Service-Worker-Allowed", value: "/" }, { key: "X-Content-Type-Options", value: "nosniff" }] }];
  },
  serverExternalPackages: ["pdf-parse", "pdfjs-dist", "@napi-rs/canvas", "tesseract.js"],
  outputFileTracingIncludes: {
    "/api/ai/chat": ["./public/fonts/noto-sans/*.ttf"],
    "/api/mobile/ai/chat": ["./public/fonts/noto-sans/*.ttf"],
    "/api/dashboards/*/tables/*/export": ["./public/fonts/noto-sans/*.ttf"],
    "/api/ai/documents/summarize": aiDocumentWorkerTracing,
    "/api/ai/knowledge": aiDocumentWorkerTracing,
    "/api/internal/cron/ai-knowledge-ingestion": aiDocumentWorkerTracing,
    "/api/chat/attachments/*/summarize": aiDocumentWorkerTracing,
  },
  experimental: {
    // Avoid restoring stale development route entries after branch/route changes.
    // Production builds keep their normal cache settings.
    turbopackFileSystemCacheForDev: false,
    serverActions: {
      // Hỗ trợ mẻ upload tối đa 5 file x 10MB = 50MB + multipart overhead
      bodySizeLimit: "60mb",
    },
  },
};

export default nextConfig;
