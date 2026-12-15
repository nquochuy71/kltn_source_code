import type { MetadataRoute } from "next";
import { DEFAULT_THEME } from "@/lib/theme-presets";
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/", name: "KLTN ERP — Quản trị doanh nghiệp", short_name: "KLTN ERP",
    description: "Không gian làm việc kế toán, khách hàng và vận hành doanh nghiệp.",
    lang: "vi", start_url: "/", scope: "/", display: "standalone",
    background_color: "#ffffff", theme_color: DEFAULT_THEME.primary,
    icons: [
      { src: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    categories: ["business", "finance", "productivity"],
    shortcuts: [
      { name: "Bàn làm việc", url: "/" },
      { name: "Việc của tôi", url: "/work" },
      { name: "Trung tâm thông báo", url: "/notifications" },
    ],
  };
}
