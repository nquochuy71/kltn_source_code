import { z } from "zod";
import { mobileError, mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { withMobileProfile } from "@/modules/hr/mobile-profile";
import { listEmployeePublicProfiles } from "@/modules/hr/profile-service";

const QuerySchema = z.object({
  q: z.string().trim().max(100).default(""),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export async function OPTIONS() { return mobileOptions(); }

export async function GET(request: Request) {
  return withMobileProfile(request, async userId => {
    const parsed = QuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return mobileError("INVALID_INPUT", "Bộ lọc nhân viên không hợp lệ.", 422);
    const { q, page, limit } = parsed.data;
    return mobileSuccess(await listEmployeePublicProfiles(userId, q, page, limit));
  });
}
