export function isCalendarReminderDue(startDate: string, daysBefore: number, today: string, remindedOn: string | null) {
  if (daysBefore < 0 || remindedOn !== null || startDate < today) return false;
  const reminderDate = new Date(Date.parse(`${startDate}T00:00:00Z`) - daysBefore * 86_400_000);
  return reminderDate.toISOString().slice(0, 10) <= today;
}
