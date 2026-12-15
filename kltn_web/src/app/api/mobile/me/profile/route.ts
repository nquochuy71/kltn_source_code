import { revalidatePath } from "next/cache";
import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { withMobileProfile } from "@/modules/hr/mobile-profile";
import { getPersonalProfile, updatePersonalProfile } from "@/modules/hr/profile-service";

export async function OPTIONS() { return mobileOptions(); }

export async function GET(request: Request) {
  return withMobileProfile(request, async userId =>
    mobileSuccess(await getPersonalProfile(userId, "/api/mobile/me/avatar")),
  );
}

export async function PATCH(request: Request) {
  return withMobileProfile(request, async userId => {
    const result = await updatePersonalProfile(userId, await request.json());
    revalidatePath("/profile");
    return mobileSuccess(await getPersonalProfile(userId, "/api/mobile/me/avatar"), result.message);
  });
}
