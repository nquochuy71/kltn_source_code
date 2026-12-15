import { redirect } from "next/navigation";

// Keep old bookmarks working; the opportunity page checks authentication and access.
export default async function LegacyQuoteBuilderPage({ searchParams }: {
  searchParams: Promise<{ leadId?: string }>;
}) {
  const { leadId } = await searchParams;
  redirect(leadId ? `/sales/${encodeURIComponent(leadId)}?tab=quote` : "/sales");
}