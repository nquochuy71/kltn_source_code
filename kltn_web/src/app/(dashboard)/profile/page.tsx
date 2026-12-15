import { UserRound } from "lucide-react";
import { PersonalProfileClient } from "@/modules/hr/components/PersonalProfileClient";
import { getMyProfileAction } from "@/modules/hr/profile-actions";

export default async function PersonalProfilePage() {
  const result = await getMyProfileAction();

  if (!result.success) {
    return (
      <div className="rounded-lg border border-red-200 bg-white p-6 dark:border-red-900 dark:bg-zinc-950">
        <div className="flex items-center gap-2 text-red-700 dark:text-red-300">
          <UserRound className="h-5 w-5" />
          <h1 className="font-semibold">Không thể tải hồ sơ cá nhân</h1>
        </div>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">{result.error}</p>
      </div>
    );
  }

  return <PersonalProfileClient initialProfile={result.data} />;
}
