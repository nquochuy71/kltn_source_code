"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { AiConversationSession } from "../conversation-session";

const ConversationContext = createContext<AiConversationSession | null>(null);

export function AiConversationSessionProvider({ children }: { children: ReactNode }) {
  const [session] = useState(() => new AiConversationSession());
  useEffect(() => session.dispose, [session]);
  return <ConversationContext.Provider value={session}>{children}</ConversationContext.Provider>;
}

export function useAiConversationSession() {
  const session = useContext(ConversationContext);
  if (!session) throw new Error("AiConversationSessionProvider is required.");
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  return { session, state };
}
