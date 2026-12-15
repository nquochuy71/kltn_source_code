import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { withMobileProfile } from "@/modules/hr/mobile-profile";
import { changePersonalPassword } from "@/modules/hr/profile-service";

export async function OPTIONS() { return mobileOptions(); }

export async function POST(request: Request) {
  return withMobileProfile(request, async (userId, sessionId) => {
    const result = await changePersonalPassword(userId, await request.json(), sessionId);
    return mobileSuccess(null, result.message);
  });
}
