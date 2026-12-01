import { campaigns, channels, msos, sponsors, states } from "@/db/entities";
import { requireAdmin } from "@/lib/auth";
import { monthLabel, todayStr } from "@/lib/date";
import { handle } from "@/lib/http";
import type { DashboardData } from "@/lib/types";

export const dynamic = "force-dynamic";

function lastSixMonths(today: string): string[] {
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  const keys: string[] = [];
  for (let i = 0; i < 6; i++) {
    keys.unshift(`${y}-${String(m).padStart(2, "0")}`);
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return keys;
}

export const GET = handle(async (_req: Request) => {
  await requireAdmin();
  const today = todayStr();
  const months = lastSixMonths(today);
  const since = `${months[0]}-01`;

  const [channelRows, sponsorRows, campaignRows, msoRows] = await Promise.all([
    channels.all(),
    sponsors.all(),
    campaigns.all(),
    msos.all(),
  ]);

  const totals = {
    channels: channelRows.length,
    sponsors: sponsorRows.length,
    campaigns: campaignRows.length,
    msos: msoRows.length,
  };
  const chan = {
    active: channelRows.filter((c) => c.active).length,
    inactive: channelRows.filter((c) => !c.active).length,
  };
  const withCampaigns = new Set(campaignRows.map((c) => c.sponsorId)).size;
  const spon = { withCampaigns: withCampaigns, without: sponsorRows.length - withCampaigns };
  const camp = {
    running: campaignRows.filter((c) => c.startDate <= today && c.endDate >= today).length,
    upcoming: campaignRows.filter((c) => c.startDate > today).length,
    completed: campaignRows.filter((c) => c.endDate < today).length,
  };

  // Channels by state (top 6)
  const stateRows = await states.all();
  const stateName = new Map(stateRows.map((s) => [s.id, s.name]));
  const byStateCount = new Map<string, number>();
  for (const c of channelRows) {
    if (!c.stateId) continue;
    const name = stateName.get(c.stateId);
    if (!name) continue;
    byStateCount.set(name, (byStateCount.get(name) ?? 0) + 1);
  }
  const byState = [...byStateCount.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);

  const series = (rows: { key: string }[]) =>
    months.map((k) => ({ label: monthLabel(`${k}-01`), value: rows.filter((r) => r.key === k).length }));
  const campaignsByMonth = series(campaignRows.filter((c) => c.startDate >= since).map((c) => ({ key: c.startDate.slice(0, 7) })));
  const channelsByMonth = series(
    channelRows
      .filter((c) => c.createdAt >= new Date(`${since}T00:00:00Z`).toISOString())
      .map((c) => ({ key: c.createdAt.slice(0, 7) })),
  );
  const sponsorsByMonth = series(
    sponsorRows
      .filter((s) => s.createdAt >= new Date(`${since}T00:00:00Z`).toISOString())
      .map((s) => ({ key: s.createdAt.slice(0, 7) })),
  );

  const endingSoon = campaignRows
    .filter((c) => c.startDate <= today && c.endDate >= today)
    .sort((a, b) => a.endDate.localeCompare(b.endDate))
    .slice(0, 5)
    .map((c) => ({
      id: c.id,
      name: c.name,
      sponsorName: sponsorRows.find((s) => s.id === c.sponsorId)?.name ?? "",
      endDate: c.endDate,
    }));

  const data: DashboardData = {
    totals,
    channels: chan,
    sponsors: spon,
    campaigns: camp,
    channelsByState: byState,
    campaignsByMonth,
    channelsByMonth,
    sponsorsByMonth,
    endingSoon,
  };
  return Response.json(data);
});