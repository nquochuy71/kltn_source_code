import { CalendarView } from "@/modules/calendar/components/CalendarView";
import { requireActor } from "@/lib/actor";

export default async function CalendarPage() {
  await requireActor();
  return (
    <div className="space-y-5">
      <CalendarView />
    </div>
  );
}
