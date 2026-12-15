import { LeaveRequestRecord } from "@/modules/hr/components/LeaveRequestRecord";

export default async function LeaveApprovalDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LeaveRequestRecord key={id} id={id} reviewing />;
}
