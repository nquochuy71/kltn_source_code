import { redirect } from "next/navigation";

export default function MenuSettingsPage() {
  redirect("/admin?tab=menu");
}
