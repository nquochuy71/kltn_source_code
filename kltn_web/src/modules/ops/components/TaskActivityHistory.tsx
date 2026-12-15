import { FileText, History } from "lucide-react";

export function TaskActivityHistory({ events, variant, stepNames }: { variant?: "drawer"; stepNames?: Record<string, string | undefined>; events: {
  id: string; taskId?: string; title: string; actorName: string; createdAt: string; detail: string | null;
  files?: { id: string; title: string; attachmentId: string | null }[];
}[] }) {
  if (variant === "drawer") {
    return (
      <section aria-label="Lịch sử thao tác">
        {events.length ? (
          <ol className="ml-2 border-l border-brand-200">
            {events.map((event) => (
              <li key={event.id} className="relative space-y-1 pb-5 pl-5 text-sm last:pb-0">
                <span aria-hidden className="absolute -left-1 top-1.5 size-2 rounded-full bg-brand-600 ring-4 ring-white" />
                <p className="break-words font-semibold text-zinc-900">{event.title}</p>
                {event.taskId && stepNames?.[event.taskId] && (
                  <p className="break-words text-xs text-brand-700">{stepNames[event.taskId]}</p>
                )}
                <p className="flex flex-wrap gap-x-2 text-xs text-zinc-600">
                  <span>{event.actorName}</span>
                  <time dateTime={event.createdAt}>
                    {new Date(event.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
                  </time>
                </p>
                {event.detail && <p className="whitespace-pre-wrap break-words text-zinc-700">{event.detail}</p>}
                {event.files?.map((file) => file.attachmentId ? (
                  <a key={file.id} className="flex w-fit max-w-full items-start gap-1.5 rounded-md bg-brand-50 px-2 py-1 text-xs text-brand-700 hover:underline"
                    href={`/api/files/${file.attachmentId}`}><FileText className="size-3.5 shrink-0" /><span className="break-all">{file.title}</span></a>
                ) : <p key={file.id} className="break-words text-xs text-zinc-600">{file.title}</p>)}
              </li>
            ))}
          </ol>
        ) : (
          <div className="rounded-lg border border-dashed border-brand-200 bg-brand-50/40 px-5 py-8 text-center">
            <History className="mx-auto mb-2 size-5 text-brand-600" />
            <p className="text-sm text-zinc-600">Chưa có thao tác nào được ghi nhận.</p>
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="space-y-3 rounded-xl border border-brand-200 bg-white p-4">
      <h2 className="flex items-center gap-2 font-semibold"><History className="size-4 text-brand-700" /> Lịch sử thao tác</h2>
      {events.length ? (
        <ol className="max-h-96 divide-y divide-brand-100 overflow-y-auto">
          {events.map((event) => (
            <li key={event.id} className="space-y-1 py-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <strong>{event.title}</strong>
                <time className="text-xs text-zinc-500" dateTime={event.createdAt}>
                  {new Date(event.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
                </time>
              </div>
              <p className="text-xs text-zinc-600">{event.actorName}</p>
              {event.detail && <p className="whitespace-pre-wrap break-words text-zinc-700">{event.detail}</p>}
              {event.files?.map((file) => file.attachmentId ? (
                <a key={file.id} className="block text-brand-700 underline" href={`/api/files/${file.attachmentId}`}>{file.title}</a>
              ) : <p key={file.id}>{file.title}</p>)}
            </li>
          ))}
        </ol>
      ) : <p className="text-sm text-zinc-500">Chưa có lịch sử thao tác.</p>}
    </section>
  );
}
