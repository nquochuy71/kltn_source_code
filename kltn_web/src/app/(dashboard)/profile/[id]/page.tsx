import { EmployeeProfilePage } from "@/modules/hr/components/EmployeeProfilePage";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function EmployeePublicProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EmployeeProfilePage userId={id} />;
}
