"use server";

import { auth } from "@/lib/auth";
import { toUserMessage } from "@/lib/errors";
import { revalidatePath } from "next/cache";
import { prepareQuoteEmail, sendQuoteEmail } from "./quote-email";

export async function prepareQuoteEmailAction(leadId: string) {
  try {
    const session = await auth();
    if (!session?.user?.id) return { success: false as const, error: "Vui lòng đăng nhập lại." };
    const data = await prepareQuoteEmail({ id: session.user.id, role: session.user.role }, leadId);
    return { success: true as const, data };
  } catch (error) {
    return { success: false as const, error: toUserMessage(error) };
  }
}

export async function sendQuoteEmailAction(input: unknown) {
  try {
    const session = await auth();
    if (!session?.user?.id) return { success: false as const, error: "Vui lòng đăng nhập lại." };
    const data = await sendQuoteEmail({ id: session.user.id, role: session.user.role }, input);
    revalidatePath("/sales");
    revalidatePath("/sales/[id]", "page");
    return { success: true as const, data };
  } catch (error) {
    return { success: false as const, error: toUserMessage(error) };
  }
}
