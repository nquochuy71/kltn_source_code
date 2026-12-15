import { redirect } from "next/navigation";

export default function RolesSettingsPage() {
  redirect("/admin?tab=access");
}
