import { campaigns, sponsors } from "@/db/entities";
import { requireAdmin } from "@/lib/auth";
import { loadCampaignDetails, type CampaignWhere } from "@/lib/campaigns";
import { todayStr } from "@/lib/date";
import { handle, isId, paging } from "@/lib/http";
import { campaignSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: Request) => {
  await requireAdmin();
  const { u, page, pageSize, q, offset } = paging(req);
  const today = todayStr();
  const status = u.searchParams.get("status");
  const sponsorId = u.searchParams.get("sponsorId") ?? "";

  // Base set: all campaigns, filtered in memory (dataset is admin-scoped and small).
  let rows = await campaigns.all();
  if (q) {
    const needle = q.toLowerCase();
    const sponsorRows = (await sponsors.all()).filter((s) => s.name.toLowerCase().includes(needle));
    const sponsorIds = new Set(sponsorRows.map((s) => s.id));
    rows = rows.filter((r) => r.name.toLowerCase().includes(needle) || sponsorIds.has(r.sponsorId));
  }
  if (sponsorId) {
    if (!isId(sponsorId)) return Response.json({ items: [], total: 0, page, pageSize });
    rows = rows.filter((r) => r.sponsorId === sponsorId);
  }
  if (status === "running") rows = rows.filter((r) => r.startDate <= today && r.endDate >= today);
  if (status === "upcoming") rows = rows.filter((r) => r.startDate > today);
  if (status === "completed") rows = rows.filter((r) => r.endDate < today);

  const total = rows.length;
  const pageRows = rows.slice(offset, offset + pageSize);
  const details = await loadCampaignDetails({ where: { ids: pageRows.map((r) => r.id) } });
  return Response.json({ items: details, total, page, pageSize });
});

export const POST = handle(async (req: Request) => {
  await requireAdmin();
  const body = campaignSchema.parse(await req.json());
  const res = await campaigns.create({
    name: body.name,
    sponsorId: body.sponsorId,
    startDate: body.startDate,
    endDate: body.endDate,
    slot: body.slot,
    stateIds: body.stateIds,
    districtIds: body.districtIds,
    channelIds: body.channelIds,
    createdAt: new Date().toISOString(),
  });
  return Response.json({ id: res.id }, { status: 201 });
});

export type CampaignFilter = CampaignWhere;
