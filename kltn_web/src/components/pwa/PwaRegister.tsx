"use client";
import { usePathname } from "next/navigation";
import { clearAppBadge } from "@/lib/pwa-badge";
import { useEffect } from "react";
import { registerPwaWorker } from "@/lib/pwa-registration";
import { usePwaInstall } from "@/hooks/use-pwa-install";
export function PwaRegister() {
  const pathname = usePathname();
  useEffect(() => { if (pathname === "/login") clearAppBadge(); }, [pathname]);
  usePwaInstall(); // Capture install events even before the authenticated header mounts.
  useEffect(() => {
    const register = () => { void registerPwaWorker().catch(() => {}); };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);
  return null;
}
