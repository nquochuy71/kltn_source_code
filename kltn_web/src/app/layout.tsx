import type { Metadata, Viewport } from "next";
import { PwaRegister } from "@/components/pwa/PwaRegister";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { DEFAULT_THEME } from "@/lib/theme-presets";
import { Toaster } from "sonner";
import { ConfirmProvider } from "@/components/common/ConfirmProvider";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  applicationName: "KLTN ERP",
  appleWebApp: { capable: true, title: "KLTN ERP", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192x192.png", apple: "/icons/apple-touch-icon.png" },
  title: "Hệ thống Quản trị Doanh nghiệp Hợp nhất ERP/CRM",
  description: "Nền tảng Quản trị Doanh nghiệp Dịch vụ Mở tích hợp Trợ lý AI",
};
export const viewport: Viewport = { themeColor: DEFAULT_THEME.primary };

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="vi"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        <ThemeProvider>
          <PwaRegister />
          <ConfirmProvider>
            {children}
          </ConfirmProvider>
          <Toaster
            position="top-right"
            closeButton
            richColors={false}
            theme="light"
            toastOptions={{
              classNames: {
                toast: "group toast rounded-lg border p-4 shadow-xl font-sans flex items-center gap-3 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 border-zinc-200 dark:border-zinc-800 data-[type=success]:bg-brand-50 dark:data-[type=success]:bg-brand-950/20 data-[type=success]:text-brand-700 dark:data-[type=success]:text-brand-400 data-[type=success]:border-brand-200/60 dark:data-[type=success]:border-brand-900/30 data-[type=error]:bg-red-50 dark:data-[type=error]:bg-red-950/20 data-[type=error]:text-red-700 dark:data-[type=error]:text-red-400 data-[type=error]:border-red-200/60 dark:data-[type=error]:border-red-900/30 data-[type=info]:bg-blue-50 dark:data-[type=info]:bg-blue-950/20 data-[type=info]:text-blue-700 dark:data-[type=info]:text-blue-400 data-[type=info]:border-blue-200/60 dark:data-[type=info]:border-blue-900/30 data-[type=warning]:bg-amber-50 dark:data-[type=warning]:bg-amber-950/20 data-[type=warning]:text-amber-700 dark:data-[type=warning]:text-amber-400 data-[type=warning]:border-amber-200/60 dark:data-[type=warning]:border-amber-900/30",
                description: "text-zinc-500 dark:text-zinc-400",
                actionButton: "bg-brand-500 hover:bg-brand-600 text-white font-semibold rounded-lg text-xs py-1.5 px-3",
                cancelButton: "bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-900 dark:text-zinc-300 font-medium rounded-lg text-xs py-1.5 px-3",
              }
            }}
          />
        </ThemeProvider>
      </body>
    </html>
  );
}
