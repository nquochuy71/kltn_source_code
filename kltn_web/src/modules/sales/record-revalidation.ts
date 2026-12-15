import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

const revisionCookie = "sales-record-revision";

export async function readSalesRecordRevision() {
  return (await cookies()).get(revisionCookie)?.value ?? "initial";
}

// A mutation changes the browser's query keys alongside Next's route cache.
export async function revalidateSalesRecords(...paths: string[]) {
  (await cookies()).set(revisionCookie, randomUUID(), { httpOnly: true, sameSite: "lax", path: "/" });
  for (const path of paths) revalidatePath(path);
}
