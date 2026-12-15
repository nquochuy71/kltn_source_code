import { createHash } from "node:crypto";
import { explicitMeetingDate, parseMeetingActionItems } from "./meeting-action-items";
import { MEETING_TASK_TITLE_MAX_LENGTH, type MeetingTaskProposal } from "./meeting-task-schema";

export { matchMeetingTaskAssignee } from "./meeting-action-items";

export function extractMeetingTaskProposals(actionItems: string): Omit<MeetingTaskProposal, "assigneeId" | "created">[] {
  const proposals = new Map<string, Omit<MeetingTaskProposal, "assigneeId" | "created">>();
  for (const item of parseMeetingActionItems(actionItems)) {
    const actionKey = createHash("sha256").update(JSON.stringify(item)).digest("hex").slice(0, 32);
    proposals.set(actionKey, {
      actionKey,
      title: item.title.slice(0, MEETING_TASK_TITLE_MAX_LENGTH),
      personName: item.personName,
      dueText: item.dueText,
      dueAt: explicitMeetingDate(item.dueText),
      note: item.notes.join("\n"),
    });
  }
  return [...proposals.values()];
}
