export function calendarEventPath(id: string) {
  return `/calendar?eventId=${encodeURIComponent(id)}`;
}
