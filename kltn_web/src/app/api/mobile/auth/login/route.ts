import { auditAuth } from "@/lib/audit";
import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  signMobileTokens,
  StaleMobileCredentialsError,
  mobileSuccess,
  mobileError,
  mobileOptions,
} from "@/lib/mobile-auth";

const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Email không đúng định dạng"),
  password: z.string().min(1, "Vui lòng nhập mật khẩu"),
});

export async function OPTIONS() {
  return mobileOptions();
}

export async function POST(req: NextRequest) {
  const fail = (reason: string) => auditAuth("mobile", "failed", { reason, headers: req.headers });
  try {
    const body = await req.json();
    const parsed = LoginSchema.safeParse(body);

    if (!parsed.success) {
      await fail("INVALID_INPUT");
      return mobileError(
        "INVALID_INPUT",
        parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ",
        400
      );
    }

    const { email, password } = parsed.data;

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase().trim() },
      include: {
        department: { select: { id: true, name: true, code: true } },
        position: { select: { id: true, name: true } },
        employeeProfile: { select: { code: true, position: true, phone: true } },
      },
    });

    if (!user || !user.passwordHash) {
      await fail("INVALID_CREDENTIALS");
      return mobileError(
        "INVALID_CREDENTIALS",
        "Email hoặc mật khẩu không chính xác",
        401
      );
    }

    if (!user.active || user.deletedAt) {
      await fail("ACCOUNT_DISABLED");
      return mobileError(
        "ACCOUNT_DISABLED",
        "Tài khoản đã bị tạm khóa hoặc ngừng hoạt động",
        403
      );
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      await fail("INVALID_CREDENTIALS");
      return mobileError(
        "INVALID_CREDENTIALS",
        "Email hoặc mật khẩu không chính xác",
        401
      );
    }

    // Sinh cặp token JWT
    const tokens = await signMobileTokens({
      id: user.id,
      email: user.email,
      role: user.role,
    }, user.passwordHash);

    await auditAuth("mobile", "success", { userId: user.id, headers: req.headers });

    const userProfile = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      department: user.department?.name,
      position: user.position?.name || user.employeeProfile?.position,
      employeeCode: user.employeeProfile?.code,
    };

    return mobileSuccess(
      {
        tokens,
        user: userProfile,
      },
      "Đăng nhập thành công"
    );
  } catch (error) {
    if (error instanceof StaleMobileCredentialsError) {
      await fail("STALE_CREDENTIALS");
      return mobileError("INVALID_CREDENTIALS", "Thông tin đăng nhập đã thay đổi. Vui lòng thử lại.", 401);
    }
    if (error instanceof SyntaxError) {
      await fail("INVALID_INPUT");
      return mobileError("INVALID_INPUT", "JSON không hợp lệ", 400);
    }
    return mobileError("INTERNAL_SERVER_ERROR", "Không thể đăng nhập lúc này. Vui lòng thử lại.", 500);
  }
}
