import { create } from 'zustand';
import { getAuthSessionVersion } from '@/utils/token-storage';

export type PushRegistration = {
  userId: string;
  version: number;
  status: 'idle' | 'checking' | 'registered' | 'disabled' | 'error' | 'unsupported';
  message: string | null;
  needsSettings: boolean;
};

// OS permission is not proof that this account/device was registered with the server.
// Keep the acknowledgement in memory and bind it to the authenticated session.
export const usePushStore = create<{
  registration: PushRegistration | null;
  update: (registration: PushRegistration) => void;
  reset: () => void;
}>(set => ({
  registration: null,
  update: registration => { if (registration.version === getAuthSessionVersion()) set({ registration }); },
  reset: () => set({ registration: null }),
}));
