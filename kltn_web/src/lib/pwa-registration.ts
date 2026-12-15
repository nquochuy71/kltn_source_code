let registration: Promise<ServiceWorkerRegistration> | undefined;
export function registerPwaWorker() {
  if (!window.isSecureContext || !("serviceWorker" in navigator)) return Promise.reject(new Error("Service Worker không được hỗ trợ trên kết nối này."));
  registration ??= navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(error => { registration = undefined; throw error; });
  return registration;
}
