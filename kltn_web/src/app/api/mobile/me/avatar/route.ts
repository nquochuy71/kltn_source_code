import { revalidatePath } from "next/cache";
import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { AVATAR_MAX_SIZE_BYTES } from "@/modules/hr/profile-avatar-constants";
import { withMobileProfile } from "@/modules/hr/mobile-profile";
import { getPersonalAvatar, ProfileInputError, updatePersonalAvatar } from "@/modules/hr/profile-service";

export async function OPTIONS() { return mobileOptions(); }

export async function GET(request: Request) {
  return withMobileProfile(request, async userId => mobileSuccess(await getPersonalAvatar(userId)));
}

export async function POST(request: Request) {
  return withMobileProfile(request, async userId => {
    if (Number(request.headers.get("content-length")) > AVATAR_MAX_SIZE_BYTES + 65536) {
      throw new ProfileInputError("Ảnh đại diện không được vượt quá 2 MB.", 413);
    }
    let form: FormData;
    try { form = await request.formData(); }
    catch { throw new ProfileInputError("Vui lòng gửi ảnh đại diện dưới dạng multipart/form-data."); }
    const result = await updatePersonalAvatar(userId, form, "/api/mobile/me/avatar");
    revalidatePath("/profile");
    revalidatePath("/", "layout");
    return mobileSuccess({ avatarUrl: result.avatarUrl }, result.message);
  });
}
