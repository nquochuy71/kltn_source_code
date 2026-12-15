import { z } from "zod";
import { mobileError, mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { withMobileProfile } from "@/modules/hr/mobile-profile";
import { getEmployeePublicProfile } from "@/modules/hr/profile-service";

const IdSchema = z.string().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/);

export async function OPTIONS() { return mobileOptions(); }

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMobileProfile(request, async () => {
    const parsed = IdSchema.safeParse((await params).id);
    if (!parsed.success) return mobileError("INVALID_INPUT", "Mã nhân viên không hợp lệ.", 422);
    return mobileSuccess(await getEmployeePublicProfile(parsed.data,
      `/api/mobile/employees/${encodeURIComponent(parsed.data)}/avatar`));
  });
}
