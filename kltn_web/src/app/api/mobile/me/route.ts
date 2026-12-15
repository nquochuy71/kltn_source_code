import { NextRequest } from "next/server";
import {
  getMobileAuthUser,
  mobileSuccess,
  mobileError,
  mobileOptions,
} from "@/lib/mobile-auth";

export async function OPTIONS() {
  return mobileOptions();
}

export async function GET(req: NextRequest) {
  try {
    const user = await getMobileAuthUser(req);

    if (!user) {
      return mobileError(
        "UNAUTHORIZED",
        "Vui lòng đăng nhập để tiếp tục",
        401
      );
    }

    const userProfile = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      department: user.department?.name,
      position: user.position?.name || user.employeeProfile?.position,
      employeeCode: user.employeeProfile?.code,
    };

    return mobileSuccess(userProfile, "Lấy thông tin người dùng thành công");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Lỗi máy chủ";
    return mobileError("INTERNAL_SERVER_ERROR", message, 500);
  }
}
