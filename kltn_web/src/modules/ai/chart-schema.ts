import { z } from "zod";

export const AiChartSchema = z.object({
  type: z.literal("bar"),
  title: z.string().min(1).max(200),
  sourceMessageId: z.string().min(1).max(100),
  resource: z.string().min(1).max(100),
  points: z.array(z.object({ label: z.string().max(300), value: z.number().finite() })).min(1).max(100),
});
export type AiChart = z.infer<typeof AiChartSchema>;
