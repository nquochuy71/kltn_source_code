import { TimekeepingSettingPage } from "@/modules/timekeeping/components/TimekeepingSettingPage";

export default async function TimekeepingSettingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TimekeepingSettingPage key={id} id={id} />;
}
