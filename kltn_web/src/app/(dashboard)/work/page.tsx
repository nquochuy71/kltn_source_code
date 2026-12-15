import { MyWorkWorkspace } from "@/modules/ops/components/MyWorkWorkspace";

export const revalidate = 0;

export default async function WorkPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; category?: string }>;
}) {
  const params = await searchParams;
  const requestedPeriod = typeof params.period === "string" ? params.period.trim() : "";
  const period = requestedPeriod && requestedPeriod !== "ALL" ? requestedPeriod : undefined;
  const category = typeof params.category === "string" && params.category !== "ALL"
    ? params.category || undefined
    : undefined;

  return <MyWorkWorkspace period={period} category={category} />;
}
