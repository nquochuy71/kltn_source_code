import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { NotificationService } from "../service";
const id = randomUUID();
beforeAll(async () => { await prisma.user.create({ data: { id, email: `${id}@aggregation.test`, name: "Aggregation test", passwordHash: "test" } }); });
afterAll(async () => { await prisma.notificationAggregate.deleteMany({ where: { recipientId: id } }); await prisma.user.delete({ where: { id } }); });
it("delivers an assignment immediately and deduplicates concurrent retries without aggregation", async () => {
  const input = { type: "CRM_LEAD_ASSIGNED", title: "Bàn giao Lead", body: "Lead Alpha", link: "/sales?leadId=alpha", recipientIds: [id], excludeActorId: "test-actor", dedupeKey: "lead-alpha:" + id };
  await Promise.all(Array.from({ length: 15 }, () => NotificationService.emit(input)));
  expect(await prisma.notificationAggregate.count({ where: { recipientId: id } })).toBe(0);
  const rows = await prisma.notification.findMany({ where: { userId: id } });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ title: input.title, body: input.body, link: input.link });
});
