import type { Metadata } from "next";
import Link from "next/link";
import { InternalChatWorkspace } from "@/modules/chat/components/InternalChatWorkspace";
import { MeetingMinutesArchive } from "@/modules/chat/components/MeetingMinutesArchive";
import { getActor } from "@/lib/actor";
import { buildPolicySubject } from "@/lib/access-policy";

export const metadata: Metadata = {
  title: "Tin nhắn nội bộ | KLTN ERP/CRM",
  description: "Giao diện trao đổi nội bộ giữa các nhân sự trong công ty.",
};

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ conversation?: string; view?: string }>;
}) {
  const query = await searchParams;
  const showArchive = query.view === "minutes";
  const initialConversationId = typeof query.conversation === "string"
    ? query.conversation
    : null;

  const actor = await getActor();
  const subject = actor ? await buildPolicySubject(actor.userId) : null;
  const canUseAi = Boolean(subject && (subject.role === "CEO" || subject.permissions.has("ai.chat")));
  const tab = "inline-flex min-h-9 items-center rounded-lg px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-brand-500";
  return (
    <div className="space-y-3">
      <nav aria-label="Thảo luận" className="flex w-fit items-center gap-1 rounded-xl border border-brand-200 bg-white p-1">
        <Link href="/messages" aria-current={showArchive ? undefined : "page"} className={`${tab} ${showArchive ? "text-zinc-600 hover:bg-brand-50" : "bg-brand-100 text-brand-900"}`}>Tin nhắn</Link>
        <Link href="/messages?view=minutes" aria-current={showArchive ? "page" : undefined} className={`${tab} ${showArchive ? "bg-brand-100 text-brand-900" : "text-zinc-600 hover:bg-brand-50"}`}>Biên bản</Link>
      </nav>
      {showArchive ? <MeetingMinutesArchive /> : <InternalChatWorkspace initialConversationId={initialConversationId} canUseAi={canUseAi} />}
    </div>
  );
}
