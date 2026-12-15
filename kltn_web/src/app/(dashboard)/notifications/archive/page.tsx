import Link from "next/link";
import { requireActor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { z } from "zod";
const snapshotSchema = z.object({ title: z.string(), body: z.string().nullable(), read: z.boolean() });
export default async function NotificationArchivePage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const actor = await requireActor();
  const page = z.coerce.number().int().min(1).max(100000).catch(1).parse((await searchParams).page);
  const rows = await prisma.notificationArchive.findMany({ where: { userId: actor.userId }, orderBy: [{ archivedAt: "desc" }, { id: "desc" }], skip: (page - 1) * 50, take: 51 });
  return <main className="mx-auto max-w-4xl space-y-4 p-6"><h1 className="text-2xl font-semibold">Thông báo đã lưu trữ</h1><p className="text-sm text-zinc-500">Thông báo cũ được lưu riêng; lưu trữ không có nghĩa là bạn đã đọc.</p>{rows.slice(0, 50).map(row => { const value = snapshotSchema.safeParse(row.snapshot); return <article key={row.id} className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"><h2 className="text-sm font-semibold">{value.success ? value.data.title : "Thông báo đã lưu"}</h2><p className="text-sm text-zinc-500">{value.success && value.data.body}</p><p className="mt-2 text-xs text-zinc-400">{row.createdAt.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} · Chưa đọc khi lưu trữ</p></article>; })}{!rows.length && <p className="text-sm text-zinc-500">Chưa có thông báo lưu trữ.</p>}{page > 1 && <Link className="mr-4 text-brand-600" href={`?page=${page - 1}`}>Trang trước</Link>}{rows.length > 50 && <Link className="text-brand-600" href={`?page=${page + 1}`}>Trang tiếp</Link>}</main>;
}
