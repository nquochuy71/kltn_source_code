import { redirect } from "next/navigation";
import { requireActor } from "@/lib/actor";
import { hasEffectivePermission } from "@/lib/rbac";

export default async function TimekeepingSettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const actor = await requireActor();
  const canConfigure =
    actor.roles.includes("CEO") ||
    (await hasEffectivePermission(actor.userId, "hr.configure", actor.role));
  if (!canConfigure) redirect("/");

  return children;
}
