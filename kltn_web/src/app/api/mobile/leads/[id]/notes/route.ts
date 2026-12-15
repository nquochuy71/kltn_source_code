import { z } from "zod";
import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { addMobileLeadNote, mobileLeadId } from "@/modules/sales/mobile-leads";
import { withMobileLead } from "../../request";

export const OPTIONS = mobileOptions;
const noteInput = z.object({ text: z.string().trim().min(1, "Nhập nội dung ghi chú.").max(4000) });
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withMobileLead(request, async user => {
    const { text } = noteInput.parse(await request.json());
    return mobileSuccess(await addMobileLeadNote(user, mobileLeadId.parse((await params).id), text), "Đã lưu ghi chú.", 201);
  });
}
