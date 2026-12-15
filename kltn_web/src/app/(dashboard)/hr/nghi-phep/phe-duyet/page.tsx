import { LeaveRequestsView } from "@/modules/hr/components/LeaveRequestsView";
import { getActor } from "@/lib/actor";

export default async function LeaveApprovalPage() {
  const actor = await getActor();
  const ceoOversight = actor?.roles.includes("CEO") ?? false;
  return <LeaveRequestsView key={ceoOversight ? "ceo-approvals" : "approvals"} reviewing ceoOversight={ceoOversight} />;
}
