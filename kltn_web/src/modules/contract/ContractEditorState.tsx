"use client";

import { createContext, useContext, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";

type EditorState = { dirty: boolean; pending: boolean };
type EditorSnapshot = EditorState & { ready: boolean };
const initialSnapshot: EditorSnapshot = { ready: false, dirty: false, pending: false };
const standaloneSnapshot: EditorSnapshot = { ready: true, dirty: false, pending: false };

export function createContractEditorStore() {
  const editors = new Map<string, EditorState>();
  const listeners = new Set<() => void>();
  let snapshot = initialSnapshot;
  function publish() {
    const states = [...editors.values()];
    const next = { ready: editors.has("contract"), dirty: states.some((state) => state.dirty), pending: states.some((state) => state.pending) };
    if (next.ready === snapshot.ready && next.dirty === snapshot.dirty && next.pending === snapshot.pending) return;
    snapshot = next;
    listeners.forEach((listener) => listener());
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    update(id: string, state: EditorState) { editors.set(id, state); publish(); },
    remove(id: string) { editors.delete(id); publish(); },
  };
}

const Context = createContext<ReturnType<typeof createContractEditorStore> | null>(null);

export function ContractEditorProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createContractEditorStore);
  return <Context.Provider value={store}>{children}</Context.Provider>;
}

export function useReportContractEditor(id: string, dirty: boolean, pending: boolean) {
  const store = useContext(Context);
  useLayoutEffect(() => { store?.update(id, { dirty, pending }); }, [store, id, dirty, pending]);
  useLayoutEffect(() => () => { store?.remove(id); }, [store, id]);
}

const noSubscription = () => () => {};
const getStandaloneSnapshot = () => standaloneSnapshot;
const getServerSnapshot = () => initialSnapshot;

export function useContractEditorState() {
  const store = useContext(Context);
  return useSyncExternalStore(store?.subscribe ?? noSubscription, store?.getSnapshot ?? getStandaloneSnapshot, store ? getServerSnapshot : getStandaloneSnapshot);
}

export function contractEditorBlockReason(editor: EditorSnapshot): string | null {
  if (!editor.ready) return "Đang tải thông tin hợp đồng.";
  if (editor.pending) return "Đang lưu hoặc cập nhật dữ liệu hợp đồng. Vui lòng chờ.";
  if (editor.dirty) return "Lưu thay đổi trước khi kích hoạt hợp đồng.";
  return null;
}
