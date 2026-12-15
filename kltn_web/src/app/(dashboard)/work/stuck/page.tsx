import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/db";
import { getStuckTasksForUser } from "@/modules/ops/service";
import { StuckBoard } from "./StuckBoard";

export const revalidate = 0; // Disable cache for real-time alerts

export default async function StuckPage() {
  const user = await requireUser();

  const [mappedTasks, usersList] = await Promise.all([
    getStuckTasksForUser(user.id, user.role),
    prisma.user.findMany({
      where: {
        deletedAt: null,
        active: true,
      },
      select: {
        id: true,
        name: true,
      },
    }),
  ]);

  return (
    <StuckBoard
      tasks={mappedTasks}
      currentUserId={user.id}
      currentUserRole={user.role}
      usersList={usersList}
    />
  );
}
