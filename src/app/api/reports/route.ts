import { campaigns, sponsors } from "@/db/entities";
import { requireAdmin } from "@/lib/auth";
import { loadCampaignDetails } from "@/lib/campaigns";
import { todayStr } from "@/lib/date";
import { handle, isId } from "@/lib/http";

export const dynamic = "force-dynamic";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Campaign report: campaigns overlapping [from, to], optionally filtered by status / company.
export const GET = handle(async (req: Request) => {
  await requireAdmin();
  const u = new URL(req.url);
  const today = todayStr();
  const from = u.searchParams.get("from") ?? "";
  const to = u.searchParams.get("to") ?? "";
  const status = u.searchParams.get("status");
  const sponsorId = u.searchParams.get("sponsorId") ?? "";

  let rows = await campaigns.all();
  if (DATE.test(from)) rows = rows.filter((r) => r.endDate >= from);
  if (DATE.test(to)) rows = rows.filter((r) => r.startDate <= to);
  if (sponsorId) {
    if (!isId(sponsorId)) return Response.json({ items: [] });
    rows = rows.filter((r) => r.sponsorId === sponsorId);
  }
  if (status === "running") rows = rows.filter((r) => r.startDate <= today && r.endDate >= today);
  if (status === "upcoming") rows = rows.filter((r) => r.startDate > today);
  if (status === "completed") rows = rows.filter((r) => r.endDate < today);

  const ids = rows.map((r) => r.id);
  const items = await loadCampaignDetails({ where: { ids } });
  return Response.json({ items });
});