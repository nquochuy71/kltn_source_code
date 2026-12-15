import { z } from "zod";

export const MEETING_AUDIO_MIME = "audio/webm";
export const MEETING_MAX_MINUTES = 60;
export const MEETING_PART_MINUTES = 15;
export const MEETING_MAX_PARTS = MEETING_MAX_MINUTES / MEETING_PART_MINUTES;
export const MEETING_MAX_BYTES = 10 * 1024 * 1024;
export const MEETING_SECTION_MAX_LENGTH = 4_000;

export const MEETING_SECTIONS = {
  discussion: "Vấn đề đã thảo luận",
  decisions: "Quyết định đã thống nhất",
  actionItems: "Việc cần làm, người phụ trách và thời hạn",
  openIssues: "Nội dung còn bỏ ngỏ",
} as const;

const section = z.string().trim().max(MEETING_SECTION_MAX_LENGTH);

export const MeetingContentSchema = z.object({
  discussion: section,
  decisions: section,
  actionItems: section,
  openIssues: section,
}).strict();

export const ApproveMeetingSchema = MeetingContentSchema.refine(
  (content) => Object.values(content).some(Boolean),
  "Biên bản cần có ít nhất một mục có nội dung.",
);

export const MeetingAiResultSchema = z.object({
  transcript: z.string().trim().max(100_000),
  minutes: MeetingContentSchema,
});

export const MeetingTranscriptSchema = MeetingAiResultSchema.pick({ transcript: true });
export const MeetingRecordingIdSchema = z.uuid();
const meetingPartCount = z.number().int().min(1).max(MEETING_MAX_PARTS);
export const MeetingRecordingSchema = z.object({
  recordingId: MeetingRecordingIdSchema,
  partCount: meetingPartCount,
}).strict();
export const MeetingPartSchema = z.object({
  recordingId: MeetingRecordingIdSchema,
  partCount: z.string().regex(/^\d$/).transform(Number).pipe(meetingPartCount),
  partIndex: z.string().regex(/^\d$/).transform(Number).pipe(z.number().int().min(0).max(MEETING_MAX_PARTS - 1)),
}).refine(({ partIndex, partCount }) => partIndex < partCount, "Thứ tự đoạn ghi âm không hợp lệ.");

export type MeetingRecording = z.infer<typeof MeetingRecordingSchema>;
export type MeetingPart = z.infer<typeof MeetingPartSchema>;

export type MeetingContent = z.infer<typeof MeetingContentSchema>;

export type MeetingActionPerson = { mention: string; id: string; name: string; avatarUrl?: string };

export type MeetingMinutesView = {
  content: MeetingContent;
  transcript?: string;
  approvedAt: string | null;
  actionPeople?: MeetingActionPerson[];
  viewerUserId?: string;
};

export type MeetingMinutesState = {
  minutes: MeetingMinutesView | null;
  canRecord: boolean;
  recordingUnavailableReason?: string;
};
