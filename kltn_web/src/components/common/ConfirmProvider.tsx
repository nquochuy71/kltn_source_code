"use client";

import React, { createContext, useContext, useState, useRef } from "react";
import { X, AlertTriangle } from "lucide-react";

type ConfirmOptions = {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "brand" | "danger" | "warning";
};

type ConfirmContextType = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmContextType | null>(null);

export function useConfirm() {
  const context = useContext(ConfirmContext);
  if (!context) {
    throw new Error("useConfirm must be used within a ConfirmProvider");
  }
  return context;
}

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{
    open: boolean;
    title: string;
    description?: string;
    confirmLabel: string;
    cancelLabel: string;
    variant: "brand" | "danger" | "warning";
  }>({
    open: false,
    title: "",
    confirmLabel: "Xác nhận",
    cancelLabel: "Hủy",
    variant: "brand",
  });

  const resolverRef = useRef<((value: boolean) => void) | null>(null);

  const confirm = (options: ConfirmOptions): Promise<boolean> => {
    setState({
      open: true,
      title: options.title,
      description: options.description,
      confirmLabel: options.confirmLabel ?? "Xác nhận",
      cancelLabel: options.cancelLabel ?? "Hủy",
      variant: options.variant ?? "brand",
    });

    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
    });
  };

  const handleClose = (value: boolean) => {
    setState((prev) => ({ ...prev, open: false }));
    if (resolverRef.current) {
      resolverRef.current(value);
    }
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="relative w-full max-w-md rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-2xl animate-in zoom-in-95 duration-200">
            {/* Close Button */}
            <button
              onClick={() => handleClose(false)}
              className="absolute right-4 top-4 rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 hover:text-zinc-800 dark:hover:text-zinc-200 transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>

            {/* Modal Title with Optional Icon */}
            <div className="flex items-start gap-3">
              {state.variant !== "brand" && (
                <div className={`mt-0.5 rounded-full p-1.5 shrink-0 ${
                  state.variant === "danger" 
                    ? "bg-red-50 text-red-650 dark:bg-red-950/30 dark:text-red-400" 
                    : "bg-amber-50 text-amber-650 dark:bg-amber-950/30 dark:text-amber-400"
                }`}>
                  <AlertTriangle className="h-4 w-4" />
                </div>
              )}
              <div className="flex-1">
                <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50 pr-6">
                  {state.title}
                </h3>

                {/* Modal Description */}
                {state.description && (
                  <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    {state.description}
                  </p>
                )}
              </div>
            </div>

            {/* Actions Footer */}
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => handleClose(false)}
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-zinc-650 dark:text-zinc-350 transition-colors cursor-pointer select-none"
              >
                {state.cancelLabel}
              </button>
              <button
                type="button"
                onClick={() => handleClose(true)}
                className={`rounded-lg px-4 py-2.5 text-xs font-semibold text-white  transition-all cursor-pointer select-none ${
                  state.variant === "danger"
                    ? "bg-red-600 hover:bg-red-700 "
                    : state.variant === "warning"
                      ? "bg-amber-500 hover:bg-amber-600 "
                      : "bg-brand-500 hover:bg-brand-600 "
                }`}
              >
                {state.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
