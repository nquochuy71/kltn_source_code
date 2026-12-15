import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { AppError } from "@/lib/errors";
import { ResolveAiMutationSchema, resolveAiMutation } from "@/modules/ai/mutations";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor();
    if (!actor) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để xử lý yêu cầu xác nhận." },
        { status: 401 },
      );
    }

    const { id } = await context.params;
    if (!id || id.length > 64) {
      return NextResponse.json({ success: false, message: "Mã xác nhận không hợp lệ." }, { status: 422 });
    }

    const body: unknown = await request.json();
    const parsed = ResolveAiMutationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." },
        { status: 422 },
      );
    }

    const data = await resolveAiMutation(actor, id, parsed.data.decision);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json(
        { success: false, message: error.userMessage },
        { status: error.httpStatus },
      );
    }
    return NextResponse.json(
      { success: false, message: "Không thể xử lý yêu cầu xác nhận. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}
