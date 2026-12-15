"use client";

import { ExternalLink, ListTodo } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CreateAdHocTaskForm } from "@/modules/tasks/CreateAdHocTaskForm";
import { requestJson } from "../client";
import { splitMeetingActionOwners } from "../meeting-action-items";
import { createMeetingTaskAction } from "../meeting-task-actions";
import type { MeetingActionPerson } from "../meeting-minutes-schema";
import {
  MEETING_TASK_NOTE_MAX_LENGTH,
  MEETING_TASK_TITLE_MAX_LENGTH,
  type CreateMeetingTaskInput,
  type MeetingTaskProposal,
  type MeetingTasksData,
} from "../meeting-task-schema";

type ReadyTasks = Extract<MeetingTasksData, { status: "ready" }>;
export type MeetingTaskOpenRequest = { actionKey: string; focus: "summary" | "assignees" };

function TaskProposalCard({
  proposal, assignees, customers, currentUserId, initialAssigneeIds, openInitially, taskOpenRequest, busy, saving, onCreate,
}: {
  proposal: MeetingTaskProposal;
  assignees: ReadyTasks["assignees"];
  customers: ReadyTasks["customers"];
  currentUserId: string;
  initialAssigneeIds: string[];
  openInitially: boolean;
  taskOpenRequest?: MeetingTaskOpenRequest;
  busy: boolean;
  saving: boolean;
  onCreate: (input: CreateMeetingTaskInput, files: File[]) => void;
}) {
  const [open, setOpen] = useState(openInitially);
  const details = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (!taskOpenRequest || !details.current) return;
    details.current.open = true;
    const focusAssignees = taskOpenRequest.focus === "assignees";
    const target = details.current.querySelector<HTMLElement>(focusAssignees ? "[data-task-assignees]" : "summary");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: focusAssignees ? "center" : "nearest" });
  }, [taskOpenRequest]);

  if (proposal.created) {
    return (
      <div className="rounded-lg border border-brand-200 bg-brand-50 p-3">
        <p className="text-sm font-semibold text-zinc-900">{proposal.created.title || proposal.title}</p>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-600">
          <span>Đã tạo công việc{proposal.created.assigneeName ? ` · ${proposal.created.assigneeName}` : ""}</span>
          {proposal.created.href && (
            <a href={proposal.created.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline">
              {proposal.created.people.length > 1 ? "Mở lượt giao" : "Mở công việc"} <ExternalLink size={12} aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
    );
  }

  return (
    <details ref={details} open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="rounded-lg border border-zinc-200 bg-white">
      <summary className="cursor-pointer break-words px-3 py-3 text-sm font-semibold text-zinc-900">{proposal.title}</summary>
      <CreateAdHocTaskForm
        className="border-t border-zinc-100 p-4" staff={assignees} customers={customers} currentUserId={currentUserId}
        initial={{ title: proposal.title, note: proposal.note, dueAt: proposal.dueAt }}
        meetingAssignees={{ initialIds: initialAssigneeIds, personHint: proposal.personName, dueHint: proposal.dueText }}
        titleMaxLength={MEETING_TASK_TITLE_MAX_LENGTH} noteMaxLength={MEETING_TASK_NOTE_MAX_LENGTH}
        pending={saving} disabled={busy} submitLabel="Tạo công việc"
        onSubmit={(values, files) => onCreate({
          actionKey: proposal.actionKey,
          assigneeIds: values.assigneeIds,
          title: values.title,
          note: values.note,
          dueAt: values.dueAt,
          customerId: values.customerId,
          steps: values.steps,
        }, files)}
      />
    </details>
  );
}

export function MeetingTasksPanel({ inviteId, approvedAt, referenceVersion, actionPeople = [], data, onDataChange, taskOpenRequest, onBusyChange, onTasksChanged }: {
  inviteId: string;
  approvedAt: string | null;
  referenceVersion: number;
  actionPeople?: MeetingActionPerson[];
  data: MeetingTasksData | null;
  onDataChange: (data: MeetingTasksData) => void;
  taskOpenRequest: MeetingTaskOpenRequest | null;
  onBusyChange: (busy: boolean) => void;
  onTasksChanged: () => void;
}) {
  const endpoint = `/api/chat/meetings/${encodeURIComponent(inviteId)}/minutes/tasks`;
  const lifetime = useRef<AbortController | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, [endpoint]);

  useEffect(() => {
    if (!approvedAt) return;
    const controller = new AbortController();
    void requestJson<MeetingTasksData>(endpoint, { signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) onDataChange(result);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Không thể tải các việc từ biên bản.");
    });
    return () => controller.abort();
  }, [endpoint, approvedAt, reload, referenceVersion, onDataChange]);

  async function create(input: CreateMeetingTaskInput, files: File[]) {
    const signal = lifetime.current?.signal;
    if (!signal || !approvedAt || savingKey) return;
    setSavingKey(input.actionKey);
    setError("");
    onBusyChange(true);
    try {
      const attachments = new FormData();
      files.forEach(file => attachments.append("files", file));
      const result = await createMeetingTaskAction(inviteId, input, files.length ? attachments : undefined);
      if (!result.ok || !result.data) throw new Error(result.error || "Không thể tạo công việc.");
      if (!signal.aborted) {
        onDataChange(result.data);
        setReload((value) => value + 1);
        onTasksChanged();
      }
    } catch (failure) {
      if (!signal.aborted) setError(failure instanceof Error ? failure.message : "Không thể tạo công việc.");
    } finally {
      if (!signal.aborted) {
        setSavingKey(null);
        onBusyChange(false);
      }
    }
  }

  const ready = data?.status === "ready" ? data : null;
  const firstPending = ready?.proposals.find((proposal) => !proposal.created)?.actionKey;
  const confirmedPeople = new Map(actionPeople.map((person) => [person.mention, person.id]));
  const assignable = new Set(ready?.assignees.map(({ id }) => id));
  return (
    <section className="space-y-3 rounded-xl border border-brand-200 bg-brand-50/50 p-4" aria-label="Tạo công việc từ biên bản">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-900"><ListTodo size={17} className="text-brand-700" aria-hidden="true" /> Tạo công việc</h3>
        {!!ready?.proposals.length && <span className="text-xs text-zinc-600">{ready.proposals.filter(({ created }) => created).length}/{ready.proposals.length} đã tạo</span>}
      </div>
      {(!approvedAt || data?.status === "pending_approval") && <p className="text-sm text-zinc-600">Duyệt biên bản để lấy các việc có thể phân công.</p>}
      {approvedAt && !data && !error && <p role="status" className="text-sm text-zinc-600">Đang tải các việc từ biên bản…</p>}
      {data?.status === "forbidden" && <p className="text-sm text-zinc-600">Bạn chưa có quyền tạo công việc.</p>}
      {ready?.proposals.length === 0 && <p className="text-sm text-zinc-600">Biên bản đã duyệt chưa có việc cần làm.</p>}
      {ready?.proposals.map((proposal) => {
        const initialAssigneeIds = [...new Set(splitMeetingActionOwners(proposal.personName).flatMap(mention => {
          const id = confirmedPeople.get(mention);
          return id && assignable.has(id) ? [id] : [];
        }))];
        return (
          <TaskProposalCard
            key={proposal.actionKey} proposal={proposal} assignees={ready.assignees} customers={ready.customers} currentUserId={ready.currentUserId}
            initialAssigneeIds={initialAssigneeIds} taskOpenRequest={taskOpenRequest?.actionKey === proposal.actionKey ? taskOpenRequest : undefined}
            openInitially={proposal.actionKey === firstPending} busy={savingKey !== null} saving={savingKey === proposal.actionKey}
            onCreate={(input, files) => void create(input, files)}
          />
        );
      })}
      {error && (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-red-700">{error}</p>
          {!data && <button type="button" className="text-sm font-semibold text-brand-700 hover:underline" onClick={() => { setError(""); setReload((value) => value + 1); }}>Tải lại</button>}
        </div>
      )}
    </section>
  );
}
