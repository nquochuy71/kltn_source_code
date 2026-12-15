import { cn } from "@/lib/utils";

export type ErpButtonVariant = "primary" | "secondary" | "neutral" | "soft" | "danger";
export type ErpButtonSize = "sm" | "md";

const BASE =
  "inline-flex max-w-full items-center justify-center gap-2 rounded-lg border border-solid text-center font-semibold leading-normal whitespace-normal transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30 disabled:pointer-events-none disabled:opacity-50";

const VARIANTS: Record<ErpButtonVariant, string> = {
  primary:
    "border-brand-500 bg-brand-500 text-white shadow-sm hover:border-brand-600 hover:bg-brand-600 active:bg-brand-700",
  secondary:
    "border-zinc-300 bg-white text-zinc-700 hover:border-brand-400 hover:text-brand-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:border-brand-500 dark:hover:text-brand-400",
  neutral:
    "border-transparent bg-zinc-100 text-black hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700",
  soft:
    "border-brand-200 bg-brand-50 text-brand-700 hover:border-brand-300 hover:bg-brand-100 dark:border-brand-900/60 dark:bg-brand-950/30 dark:text-brand-300 dark:hover:bg-brand-950/50",
  danger:
    "border-red-500 bg-white text-red-600 hover:bg-red-50 dark:border-red-700 dark:bg-transparent dark:text-red-400 dark:hover:bg-red-950/30",
};

const SIZES: Record<ErpButtonSize, string> = {
  sm: "min-h-8 px-3 py-1 text-xs sm:px-3.5",
  md: "min-h-9 px-4 py-1.5 text-sm sm:min-h-10 sm:px-4.5",
};

export function erpButtonClass(
  variant: ErpButtonVariant = "primary",
  size: ErpButtonSize = "md",
  className?: string,
): string {
  return cn(BASE, VARIANTS[variant], SIZES[size], className);
}
