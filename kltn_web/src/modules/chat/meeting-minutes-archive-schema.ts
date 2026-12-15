import { z } from "zod";

export const MeetingMinutesArchiveQuery = z.object({
  q: z.string().trim().max(160).default(""),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
}).refine(({ from, to }) => !from || !to || from <= to, "Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.");

export type MeetingMinutesArchiveFilter = z.infer<typeof MeetingMinutesArchiveQuery>;

export type MeetingMinutesArchiveItem = {
  inviteId: string;
  conversationId: string;
  title: string;
  invitedAt: string;
  organizer: string | null;
  invitedPeople: string[];
  taskProgress: { completed: number; total: number } | null;
};

export type MeetingMinutesArchivePage = { items: MeetingMinutesArchiveItem[]; hasMore: boolean };
