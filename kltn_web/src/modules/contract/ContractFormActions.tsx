"use client";

import { useCallback, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

function subscribeToTargets(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}

const serverTarget = () => null;
const noTargetSubscription = () => () => {};

// Keep the form's save handler and pending state when its button is in the page header.
export function ContractFormActions({ targetId, children }: { targetId?: string; children: ReactNode }) {
  const getTarget = useCallback(() => targetId ? document.getElementById(targetId) : null, [targetId]);
  const target = useSyncExternalStore(targetId ? subscribeToTargets : noTargetSubscription, getTarget, serverTarget);
  if (!targetId) return children;
  return target ? createPortal(children, target) : null;
}
