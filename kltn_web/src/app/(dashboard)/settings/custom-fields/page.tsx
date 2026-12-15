import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";

export default async function RetiredSettingsPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  redirect("/settings/company");
}
