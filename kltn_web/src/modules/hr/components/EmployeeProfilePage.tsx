import { UserRound } from "lucide-react";
import { getEmployeeProfileDetailAction } from "../actions";
import { EmployeeProfileRecord } from "./EmployeeProfileRecord";

/** Both entry points use the same server-owned data contract and client form. */
export async function EmployeeProfilePage({ userId }: { userId: string }) {
  const result = await getEmployeeProfileDetailAction(userId);
  if (!result.success) return <div className="space-y-4">
    <h1 className="flex items-center gap-2 text-2xl font-bold text-zinc-900 dark:text-white"><UserRound className="h-7 w-7 text-brand-500" />Hồ sơ nhân viên</h1>
    <p role="alert" className="rounded-lg border border-red-200 bg-white p-6 text-sm text-red-700 dark:border-red-900 dark:bg-zinc-950 dark:text-red-300">{result.error}</p>
  </div>;
  const { employee, canEdit, fields } = result.data;
  return <EmployeeProfileRecord key={`${employee.id}:${employee.profile?.updatedAt ?? "public"}:${canEdit}:${Object.keys(fields).join(",")}`} data={result.data} />;
}
