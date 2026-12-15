import { SERVICE_STATUS_LABEL, ONBOARDING_STATUS_LABEL, ROLE_LABEL, formatDate, formatDateTime } from "@/lib/format";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { cn } from "@/lib/utils";
import type { Prisma, Role } from "@prisma/client";
import { handoverLabels } from "./status-schema";

type StatusEvent = Prisma.CustomerStatusHistoryGetPayload<{ include: { changedBy: { select: { id: true; name: true; role: true } } } }>;
type OnboardingEvent = Prisma.OnboardingHistoryGetPayload<{ include: { changedBy: { select: { id: true; name: true; role: true } } } }>;
const handoverStatus: Record<string, string> = { DONE: "Hoàn tất", PENDING: "Chưa hoàn tất", NA: "Không áp dụng" };

export function CustomerTimelineTab({ createdAt, statuses, onboarding, attachments, conversions, className }: {
  className?: string;
  createdAt: Date;
  statuses: StatusEvent[];
  onboarding: OnboardingEvent[];
  attachments: { id: string; originalName: string; hasFile: boolean }[];
  conversions: { id: string; createdAt: Date; user: { id: string; name: string; role: Role } | null }[];
}) {
  const events = [
    { id: "created", at: createdAt, title: "Khởi tạo hồ sơ khách hàng", detail: null, actor: null, change: null as StatusEvent | null },
    ...statuses.map((event) => ({
      id: event.id, at: event.changedAt,
      title: SERVICE_STATUS_LABEL[event.fromStatus] + " → " + SERVICE_STATUS_LABEL[event.toStatus],
      actor: event.changedBy, detail: event.reasonDetail, change: event,
    })),
    ...onboarding.map((event) => ({
      id: event.id, at: event.changedAt, title: "Tiếp nhận hồ sơ · " + ONBOARDING_STATUS_LABEL[event.toStatus],
      actor: event.changedBy, detail: event.reason, change: null,
    })),
    ...conversions.map((event) => ({
      id: event.id, at: event.createdAt, title: "Chuyển đổi cơ hội bán hàng", actor: event.user, detail: null, change: null,
    })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  return (
    <section className={cn("rounded-xl border border-zinc-200 bg-white p-5", className)}>
      <ol className="space-y-4 border-l border-brand-200 pl-4">
        {events.map(({ id, at, title, actor, detail, change }) => (
          <li key={id} className="rounded-lg border border-zinc-200 p-4 text-sm">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600">
              <time dateTime={at.toISOString()}>{formatDateTime(at)}</time>
              {actor && <><UserAvatar name={actor.name} avatarUrl={"/api/users/" + actor.id + "/avatar"} className="size-6" imageSizes="24px" />
                <span>{actor.name} · {ROLE_LABEL[actor.role]}</span></>}
            </div>
            <h3 className="mt-1 font-semibold text-brand-800">{title}</h3>
            {detail && <p className="mt-2 whitespace-pre-wrap break-words">{detail}</p>}
            {change && (
              <div className="mt-2 space-y-1 text-zinc-600">
                <p>Ngày hiệu lực {formatDate(change.effectiveDate)}{change.pausedUntil && " · Tạm ngưng đến " + formatDate(change.pausedUntil)}</p>
                {change.pauseReminderAt && <p>Ngày nhắc {formatDate(change.pauseReminderAt)}</p>}
                {change.reasonCategory && <p>Nhóm lý do {change.reasonCategory}</p>}
                {change.dissolutionRef && <p>Số quyết định {change.dissolutionRef}</p>}
                {change.handoverChecklist && typeof change.handoverChecklist === "object" && !Array.isArray(change.handoverChecklist) && (
                  <ul>{Object.entries(change.handoverChecklist).map(([key, value]) => (
                    <li key={key}>{handoverLabels[key as keyof typeof handoverLabels]} · {handoverStatus[String(value)]}</li>
                  ))}</ul>
                )}
                {attachments.filter((attachment) => change.attachmentIds.includes(attachment.id) && attachment.hasFile).map((attachment) => (
                  <a key={attachment.id} className="block break-words text-brand-700 underline" href={"/api/files/" + attachment.id}>{attachment.originalName}</a>
                ))}
              </div>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
