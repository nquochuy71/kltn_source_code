import type { ServiceStatus, TaskStatus } from "@prisma/client";
import { cn } from "@/lib/utils";
import {
  SERVICE_STATUS_LABEL,
  SERVICE_STATUS_COLOR,
  TASK_STATUS_LABEL,
  TASK_STATUS_COLOR,
} from "@/lib/format";

const BADGE_BASE =
  "inline-flex min-h-6 max-w-full items-center justify-center rounded-[5px] border-2 border-solid px-2 py-0.5 text-center text-xs font-semibold leading-normal whitespace-normal sm:px-2.5";

export function StatusBadge({
  colorClass,
  label,
  className,
}: {
  colorClass: string;
  label: string;
  className?: string;
}) {
  return <span className={cn(BADGE_BASE, colorClass, className)}>{label}</span>;
}

export function ConfigurationStatusBadge({
  configured,
  configuredLabel = "Đã thiết lập",
  unconfiguredLabel = "Chưa thiết lập",
  className,
}: {
  configured: boolean;
  configuredLabel?: string;
  unconfiguredLabel?: string;
  className?: string;
}) {
  return (
    <StatusBadge
      colorClass={configured
        ? "border-[var(--status-configured)] bg-[var(--status-configured)] text-white"
        : "border-[var(--status-unconfigured)] bg-[var(--status-unconfigured)] text-white"}
      label={configured ? configuredLabel : unconfiguredLabel}
      className={className}
    />
  );
}

export function ServiceStatusBadge({ value, className }: { value: ServiceStatus; className?: string }) {
  return (
    <StatusBadge
      colorClass={SERVICE_STATUS_COLOR[value]}
      label={SERVICE_STATUS_LABEL[value]}
      className={cn("min-w-max whitespace-nowrap", className)}
    />
  );
}

export function TaskStatusBadge({ value, className, requiresReview = false }: { value: TaskStatus; className?: string; requiresReview?: boolean }) {
  return <StatusBadge colorClass={TASK_STATUS_COLOR[value === "DONE" && requiresReview ? "REVIEW" : value]} label={value === "DONE" && requiresReview ? "Chờ nộp QC" : TASK_STATUS_LABEL[value]} className={className} />;
}
