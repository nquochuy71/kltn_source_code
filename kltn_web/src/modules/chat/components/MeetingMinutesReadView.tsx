"use client";

import { Building2, CalendarDays, Check, ChevronDown, CircleHelp, UserRound } from "lucide-react";
import { useId, useState } from "react";
import { UserProfilePopover } from "@/components/ui/UserProfilePopover";
import { explicitMeetingDate, isMeetingDepartment, parseMeetingActionItems, splitMeetingActionOwners } from "../meeting-action-items";
import { MEETING_SECTIONS, type MeetingActionPerson, type MeetingContent } from "../meeting-minutes-schema";
import type { MeetingTaskProposal } from "../meeting-task-schema";
import type { MeetingTaskOpenRequest } from "./MeetingTasksPanel";

type ActionItem = ReturnType<typeof parseMeetingActionItems>[number];
const confirmationStyle = "rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900";

function ActionCard({ item, people, assignment, onOpenTask, viewerUserId, portalContainer, onNavigate }: {
  item: ActionItem;
  people: Map<string, MeetingActionPerson>;
  assignment?: MeetingTaskProposal["created"];
  onOpenTask?: (focus: MeetingTaskOpenRequest["focus"]) => void;
  viewerUserId?: string;
  portalContainer: HTMLElement | null;
  onNavigate: () => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const separator = item.title.indexOf(";");
  const title = separator > 0 ? item.title.slice(0, separator).trim() : item.title;
  const detail = [separator > 0 ? item.title.slice(separator + 1).trim() : "", ...item.notes].filter(Boolean).join("\n");
  const mentions = splitMeetingActionOwners(item.personName);
  const owners = assignment?.people.length
    ? assignment.people.map(person => ({ name: person.name, person, department: false }))
    : mentions.map(name => ({ name, person: people.get(name), department: isMeetingDepartment(name) }));
  const uniqueOwners = [...new Map(owners.map(owner => [owner.person?.id ?? owner.name, owner])).values()];
  const dueDate = explicitMeetingDate(item.dueText);
  const due = dueDate ? dueDate.split("-").reverse().join("/") : item.dueText;

  return (
    <li className="overflow-hidden rounded-xl border border-brand-200 bg-white shadow-sm transition-colors hover:border-brand-300">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setOpen((current) => !current);
          onOpenTask?.("summary");
        }}
        className="flex w-full items-start gap-3 px-4 pt-3.5 pb-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500"
      >
        <span className="min-w-0 flex-1 space-y-1">
          <span className={`block break-words text-sm font-semibold leading-5 text-brand-900 ${open ? "" : "line-clamp-2"}`}>{title}</span>
          <span id={id} className={`block whitespace-pre-wrap break-words text-sm leading-5 text-zinc-600 empty:hidden ${open ? "" : "line-clamp-2"}`}>{detail}</span>
        </span>
        <ChevronDown size={16} aria-hidden="true" className={`mt-0.5 shrink-0 text-brand-600 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-brand-100 px-4 py-2.5 text-xs">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          {uniqueOwners.map(({ name, person, department }) => person ? (
            <UserProfilePopover key={person.id} assignee={person} viewerUserId={viewerUserId} portalContainer={portalContainer} onNavigate={onNavigate} className="min-w-0 max-w-full text-xs hover:underline" />
          ) : (
            <span key={name} className="inline-flex min-w-0 flex-wrap items-center gap-1.5 text-zinc-700">
              {department ? <Building2 size={14} className="shrink-0 text-brand-600" aria-hidden="true" /> : <UserRound size={14} className="shrink-0 text-zinc-500" aria-hidden="true" />}
              <span className="min-w-0 break-words">{name}</span>
              {!assignment && !department && (onOpenTask ? (
                <button type="button" className={`${confirmationStyle} hover:underline focus-visible:outline-2 focus-visible:outline-brand-500`} aria-label={`Xác nhận người phụ trách ${name}`} onClick={() => onOpenTask("assignees")}>Cần xác nhận</button>
              ) : <span className={confirmationStyle}>Cần xác nhận</span>)}
            </span>
          ))}
          {assignment && <span className="font-medium text-brand-700">Đã tạo công việc</span>}
          {!assignment && uniqueOwners.length === 0 && <span className="text-zinc-600">Chưa có người phụ trách</span>}
          {onOpenTask && (uniqueOwners.length === 0 || uniqueOwners.some(owner => owner.department)) && (
            <button type="button" className="font-semibold text-brand-700 hover:underline focus-visible:outline-2 focus-visible:outline-brand-500" onClick={() => onOpenTask("assignees")}>Chọn nhân sự</button>
          )}
        </div>
        <span className={`inline-flex min-w-0 items-center gap-1.5 rounded-full px-2 py-0.5 ${due ? "bg-brand-50 text-brand-800" : "bg-amber-100 text-amber-900"}`}>
          <CalendarDays size={13} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{dueDate ? <time dateTime={dueDate}>Hạn {due}</time> : due ?? "Chưa chốt hạn"}</span>
        </span>
      </div>
    </li>
  );
}

function sectionItems(text: string) {
  return text.split(/\r?\n/u).map(line => line.trim().replace(/^(?:[-*+•]\s+|\d+[.)]\s+)/u, "")).filter(Boolean);
}

export function MeetingMinutesReadView({ content, actionPeople = [], proposals, onOpenTask, viewerUserId, portalContainer, onNavigate }: {
  content: MeetingContent;
  actionPeople?: MeetingActionPerson[];
  proposals?: MeetingTaskProposal[];
  onOpenTask?: (request: MeetingTaskOpenRequest) => void;
  viewerUserId?: string;
  portalContainer: HTMLElement | null;
  onNavigate: () => void;
}) {
  const actions = parseMeetingActionItems(content.actionItems);
  const decisions = sectionItems(content.decisions);
  const openIssues = sectionItems(content.openIssues);
  const people = new Map(actionPeople.map(person => [person.mention, person]));

  return (
    <div className="space-y-5">
      {content.discussion.trim() && (
        <section className="space-y-2">
          <h3 className="font-semibold text-zinc-900">{MEETING_SECTIONS.discussion}</h3>
          <p className="whitespace-pre-wrap break-words leading-relaxed text-zinc-700">{content.discussion}</p>
        </section>
      )}
      {decisions.length > 0 && (
        <section className="space-y-2">
          <h3 className="font-semibold text-zinc-900">{MEETING_SECTIONS.decisions}</h3>
          <ul className="divide-y divide-brand-100 rounded-xl border border-brand-200 bg-white px-3.5">
            {decisions.map((decision, index) => <li key={index} className="flex gap-2 py-2.5"><Check size={16} className="mt-0.5 shrink-0 text-brand-600" aria-hidden="true" /><span className="min-w-0 break-words">{decision}</span></li>)}
          </ul>
        </section>
      )}
      <section className="space-y-2 rounded-xl bg-brand-50/55 p-3.5">
        <h3 className="font-semibold text-brand-900">Việc cần làm</h3>
        {actions.length === 0 ? (
          <p className="whitespace-pre-wrap break-words text-sm text-zinc-600">{content.actionItems.trim() || "Chưa có việc cần làm."}</p>
        ) : (
          <ul className="space-y-2.5">
            {actions.map((item, index) => {
              const proposal = proposals?.[index];
              return (
                <ActionCard key={`${index}-${item.title}`} item={item} people={people} assignment={proposal?.created}
                  onOpenTask={proposal && !proposal.created && onOpenTask ? (focus) => onOpenTask({ actionKey: proposal.actionKey, focus }) : undefined}
                  viewerUserId={viewerUserId} portalContainer={portalContainer} onNavigate={onNavigate} />
              );
            })}
          </ul>
        )}
      </section>
      {openIssues.length > 0 && (
        <section className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5">
          <h3 className="flex items-center gap-2 font-semibold text-amber-950"><CircleHelp size={16} aria-hidden="true" />{MEETING_SECTIONS.openIssues}</h3>
          <ul className="list-disc space-y-1 pl-5 text-amber-950">
            {openIssues.map((issue, index) => <li key={index} className="break-words">{issue}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
