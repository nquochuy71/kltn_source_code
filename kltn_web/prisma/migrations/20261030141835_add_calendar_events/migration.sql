-- CreateEnum
CREATE TYPE "CalendarKind" AS ENUM ('EVENT', 'REMINDER', 'TODO');

-- CreateEnum
CREATE TYPE "CalendarScope" AS ENUM ('PERSONAL', 'DEPARTMENT', 'COMPANY');

-- CreateTable
CREATE TABLE "calendar_events" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "note" TEXT,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3),
    "allDay" BOOLEAN NOT NULL DEFAULT true,
    "kind" "CalendarKind" NOT NULL DEFAULT 'EVENT',
    "location" TEXT,
    "scope" "CalendarScope" NOT NULL DEFAULT 'PERSONAL',
    "departmentId" TEXT,
    "ownerId" TEXT NOT NULL,
    "remindDaysBefore" INTEGER NOT NULL DEFAULT 1,
    "remindedOn" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "calendar_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "calendar_events_startAt_idx" ON "calendar_events"("startAt");

-- CreateIndex
CREATE INDEX "calendar_events_ownerId_idx" ON "calendar_events"("ownerId");

-- CreateIndex
CREATE INDEX "calendar_events_scope_departmentId_idx" ON "calendar_events"("scope", "departmentId");

-- CreateIndex
CREATE INDEX "calendar_events_deletedAt_startAt_idx" ON "calendar_events"("deletedAt", "startAt");

-- AddForeignKey
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
