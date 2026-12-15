"use client";
import { useSyncExternalStore } from "react";
interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}
const server = { isStandalone: false, isInstallable: false, busy: false };
let snapshot = server;
let prompt: InstallEvent | null = null;
const listeners = new Set<() => void>();
function update(value: Partial<typeof server>) { snapshot = { ...snapshot, ...value }; listeners.forEach(listener => listener()); }
function subscribe(listener: () => void) {
  listeners.add(listener);
  const mode = window.matchMedia("(display-mode: standalone)");
  const sync = () => update({ isStandalone: mode.matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone) });
  const before = (event: Event) => { event.preventDefault(); prompt = event as InstallEvent; update({ isInstallable: true }); };
  const installed = () => { prompt = null; update({ isInstallable: false }); };
  sync();
  window.addEventListener("beforeinstallprompt", before);
  window.addEventListener("appinstalled", installed);
  mode.addEventListener("change", sync);
  return () => { listeners.delete(listener); window.removeEventListener("beforeinstallprompt", before); window.removeEventListener("appinstalled", installed); mode.removeEventListener("change", sync); };
}
export function usePwaInstall() {
  const state = useSyncExternalStore(subscribe, () => snapshot, () => server);
  async function promptInstall() {
    if (!prompt || snapshot.busy) return;
    const event = prompt; prompt = null; update({ busy: true, isInstallable: false });
    try { await event.prompt(); await event.userChoice; }
    finally { update({ busy: false }); }
  }
  return { ...state, isInstallable: state.isInstallable && !state.isStandalone, promptInstall };
}
