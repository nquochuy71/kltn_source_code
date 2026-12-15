"use client";

import { useEffect, useState } from "react";

interface TaskTimerProps {
  startedAt: string | Date | null;
  pausedSeconds: number;
  status: string;
}

export function TaskTimer({ startedAt, pausedSeconds, status }: TaskTimerProps) {
  const [seconds, setSeconds] = useState<number>(() => {
    if (status !== "IN_PROGRESS" || !startedAt) return 0;
    const elapsedMs = Date.now() - new Date(startedAt).getTime();
    return Math.max(0, Math.floor(elapsedMs / 1000) - pausedSeconds);
  });

  useEffect(() => {
    if (status !== "IN_PROGRESS" || !startedAt) {
      return;
    }

    const startMs = new Date(startedAt).getTime();

    const calculateElapsed = () => {
      const elapsedMs = Date.now() - startMs;
      const elapsedSec = Math.max(0, Math.floor(elapsedMs / 1000) - pausedSeconds);
      setSeconds(elapsedSec);
    };

    // Calculate immediately
    calculateElapsed();

    const timer = setInterval(calculateElapsed, 1000);

    return () => clearInterval(timer);
  }, [startedAt, pausedSeconds, status]);

  if (status !== "IN_PROGRESS") return null;

  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;

  const pad = (n: number) => String(n).padStart(2, "0");

  return (
    <div className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 dark:bg-emerald-950/30 px-3 py-1 text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400 border border-emerald-200/50 dark:border-emerald-800/50 animate-pulse">
      <span className="relative flex h-2 w-2">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
        <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
      </span>
      <span>
        {hrs > 0 ? `${pad(hrs)}:` : ""}{pad(mins)}:{pad(secs)}
      </span>
    </div>
  );
}
