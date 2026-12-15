import { LeaveAllocationRecord } from "@/modules/hr/components/LeaveAllocationRecord";

export default async function LeaveAllocationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LeaveAllocationRecord key={id} id={id} />;
}
