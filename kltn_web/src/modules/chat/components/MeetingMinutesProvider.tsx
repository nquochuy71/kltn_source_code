"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { MeetingMinutesDialog, type MeetingMinutesTarget } from "./MeetingMinutesDialog";

const MeetingMinutesContext = createContext<{
  openMinutes: (target: MeetingMinutesTarget) => void;
  archiveRevision: number;
  isDialogOpen: boolean;
} | null>(null);

export function useMeetingMinutes() {
  const context = useContext(MeetingMinutesContext);
  if (!context) throw new Error("MeetingMinutesProvider is required.");
  return context;
}

export function MeetingMinutesProvider({ children }: { children: ReactNode }) {
  const [primary, setPrimary] = useState<MeetingMinutesTarget | null>(null);
  const [primaryOpen, setPrimaryOpen] = useState(false);
  const [viewer, setViewer] = useState<MeetingMinutesTarget | null>(null);
  const [archiveRevision, setArchiveRevision] = useState(0);
  const recordingLocked = useRef(false);
  const primaryTarget = useRef<MeetingMinutesTarget | null>(null);

  const invalidateArchive = useCallback(() => setArchiveRevision(version => version + 1), []);
  const updateRecordingLock = useCallback((locked: boolean) => { recordingLocked.current = locked; }, []);
  const openMinutes = useCallback((target: MeetingMinutesTarget) => {
    const current = primaryTarget.current;
    if (recordingLocked.current && current && current.inviteId !== target.inviteId) {
      setPrimaryOpen(false);
      setViewer(target);
      return;
    }
    setViewer(null);
    const next = current?.inviteId === target.inviteId ? { ...current, ...target } : target;
    primaryTarget.current = next;
    setPrimary(next);
    setPrimaryOpen(true);
  }, []);

  return (
    <MeetingMinutesContext.Provider value={{ openMinutes, archiveRevision, isDialogOpen: primaryOpen || viewer !== null }}>
      {children}
      {primary && (
        <MeetingMinutesDialog
          key={primary.inviteId} {...primary} open={primaryOpen}
          onOpen={() => { setViewer(null); setPrimaryOpen(true); }}
          onMinimize={() => setPrimaryOpen(false)}
          onClose={() => {
            primaryTarget.current = null;
            recordingLocked.current = false;
            setPrimary(null);
            setPrimaryOpen(false);
          }}
          onRecordingLockChange={updateRecordingLock} onMinutesChanged={invalidateArchive}
        />
      )}
      {viewer && (
        <MeetingMinutesDialog
          key={viewer.inviteId} {...viewer} open readOnlyRecording
          onClose={() => setViewer(null)} onMinutesChanged={invalidateArchive}
        />
      )}
    </MeetingMinutesContext.Provider>
  );
}
