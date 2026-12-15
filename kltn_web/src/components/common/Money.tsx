import { formatCurrency, formatShortCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";

export function Money({
  value,
  short = false,
  className,
}: {
  value: bigint | number | null | undefined;
  short?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("font-mono tracking-tight", className)}>
      {short ? formatShortCurrency(value) : formatCurrency(value)}
    </span>
  );
}

export function Code({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <span className={cn("font-mono tracking-tight text-[13px] bg-zinc-100 dark:bg-zinc-800 px-1 py-0.5 rounded", className)}>{children}</span>;
}
