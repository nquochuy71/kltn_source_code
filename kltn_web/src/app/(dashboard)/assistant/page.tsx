import { AiAssistant } from "@/modules/ai/components/AiAssistant";
import { auth } from "@/lib/auth";

export default async function AssistantPage({
  searchParams,
}: {
  searchParams: Promise<{ dashboard?: string }>;
}) {
  const session = await auth();
  const params = await searchParams;
  const rawDashboardSlug = params.dashboard?.trim().slice(0, 100);
  const dashboardSlug = rawDashboardSlug && /^[a-z0-9-]+$/.test(rawDashboardSlug)
    ? rawDashboardSlug
    : undefined;
  const initialMessage = dashboardSlug
    ? `Hãy đọc và sửa Dashboard có slug "${dashboardSlug}" theo yêu cầu sau: `
    : "";

  return <AiAssistant initialMessage={initialMessage} userName={session?.user?.name} />;
}
