import { redirect } from "next/navigation";
import { requireActor } from "@/lib/actor";
import { hasEffectivePermission } from "@/lib/rbac";
import {
  getDepartmentsAction,
  getEmployeesAction,
} from "@/modules/settings/org-actions";
import { OrgConfigurator } from "./OrgConfigurator";

export const revalidate = 0;

export default async function OrgSettingsPage() {
  const actor = await requireActor();
  const canConfigure =
    actor.roles.includes("CEO") ||
    (await hasEffectivePermission(actor.userId, "hr.configure", actor.role));
  if (!canConfigure) redirect("/");

  const [departments, employees] = await Promise.all([
    getDepartmentsAction(),
    getEmployeesAction(),
  ]);

  return (
    <OrgConfigurator
      initialDepartments={departments}
      initialEmployees={employees}
      viewerUserId={actor.userId}
    />
  );
}
