import { z } from "zod";
import { adHocTaskStepsSchema } from "@/modules/tasks/validations";

export const MEETING_TASK_TITLE_MAX_LENGTH = 300;
export const MEETING_TASK_NOTE_MAX_LENGTH = 4_000;
const entityId = z.string().trim().min(1).max(191);

export const CreateMeetingTaskSchema = z.object({
  actionKey: z.string().regex(/^[a-f0-9]{32}$/),
  title: z.string().trim().min(1, "Vui lòng nhập tiêu đề công việc.").max(MEETING_TASK_TITLE_MAX_LENGTH),
  assigneeId: entityId.optional(),
  assigneeIds: z.array(entityId).min(1).optional(),
  dueAt: z.iso.date().nullable(),
  note: z.string().trim().max(MEETING_TASK_NOTE_MAX_LENGTH).nullable(),
  customerId: entityId.nullable(),
  steps: adHocTaskStepsSchema.optional(),
}).strict().refine(
  ({ assigneeId, assigneeIds }) => Boolean(assigneeId || assigneeIds?.length) && !(assigneeId && assigneeIds),
  "Vui lòng chọn người phụ trách công việc.",
);

export type CreateMeetingTaskInput = z.infer<typeof CreateMeetingTaskSchema>;

export type MeetingTaskProposal = {
  actionKey: string;
  title: string;
  personName: string | null;
  assigneeId: string | null;
  dueAt: string | null;
  dueText: string | null;
  note: string;
  created: { href: string | null; title: string | null; assigneeName: string | null; people: { id: string; name: string }[] } | null;
};

export type MeetingTasksData =
  | { status: "pending_approval" | "forbidden" }
  | { status: "ready"; currentUserId: string; proposals: MeetingTaskProposal[];
      assignees: { id: string; name: string; label?: string }[];
      customers: { id: string; name: string; fileCode: string | null }[] };
