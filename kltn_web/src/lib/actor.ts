import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import type { Role } from "@prisma/client";
import { getUserRoles } from "@/lib/rbac";

export type Actor = { userId: string; role: Role; roles: string[] };

export async function getActor(): Promise<Actor | null> {
  const session = await auth();
  const uid = session?.user?.id;
  const email = session?.user?.email;
  if (!uid && !email) return null;

  let u = uid
    ? await prisma.user.findUnique({ where: { id: uid }, select: { id: true, role: true, deletedAt: true } })
    : null;

  if ((!u || u.deletedAt) && email) {
    u = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      select: { id: true, role: true, deletedAt: true },
    });
  }

  if (!u || u.deletedAt) return null;

  const roles = await getUserRoles(u.id, u.role);
  return { userId: u.id, role: u.role, roles };
}

export async function requireActor(redirectTo = "/login"): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect(redirectTo);
  return actor;
}
