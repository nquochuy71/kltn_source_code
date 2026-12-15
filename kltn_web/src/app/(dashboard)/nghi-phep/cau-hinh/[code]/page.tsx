import { LeaveTypeRecord } from "@/modules/hr/components/LeaveTypeRecord";

export default async function LeaveTypeDetailPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <LeaveTypeRecord key={code} code={code} />;
}
