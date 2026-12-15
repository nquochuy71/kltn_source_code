import { notFound } from "next/navigation";
import { requireActor } from "@/lib/actor";
import { hasEffectivePermission } from "@/lib/rbac";
import { getReviewQueueData } from "@/modules/ops/service";
import { ReviewQueueList } from "@/modules/ops/components/ReviewQueueList";

export const revalidate = 0;

export default async function ReviewQueuePage() {
  const actor = await requireActor();
  if (!await hasEffectivePermission(actor.userId, "tasks.view")) notFound();
  const tasks = await getReviewQueueData(actor, {}, { includeOwn: true });

  return (
    <div className="space-y-6">
      <div className="space-y-6 bg-white dark:bg-zinc-950 p-6 rounded-lg border border-zinc-200 dark:border-zinc-800 ">

        <ReviewQueueList tasks={tasks} />
      </div>
    </div>
  );
}
