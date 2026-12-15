const expiryListeners = new Set<() => void>();

export function onAuthExpired(listener: () => void) {
  expiryListeners.add(listener);
  return () => { expiryListeners.delete(listener); };
}

export function notifyAuthExpired() {
  expiryListeners.forEach(listener => listener());
}
