import "server-only";
import { campaigns, channelDistricts, channels, districts, sponsors, states } from "@/db/entities";
import { doc, TABLE } from "@/db";
import type { Campaign, Channel, District, Sponsor, State } from "@/db/schema";
import { statusOf, todayStr } from "./date";
import type { CampaignDetail } from "./types";
import { BatchGetCommand } from "@aws-sdk/lib-dynamodb";

export type CampaignDoc = Campaign;

/** Filter shape for campaign queries. All fields are exact-match; the
 * status/date/sponsor filters are composed by callers. */
export type CampaignWhere = Partial<{
  id: string;
  ids: string[];
  sponsorId: string;
  startDate: string;
  endDate: string;
}>;

const uniq = (a: string[]) => [...new Set(a)];

/** Fetch many items by id with batched BatchGet calls (100 keys per batch). */
async function getMany<T>(pk: string, ids: string[]): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const res = await doc.send(
      new BatchGetCommand({
        RequestItems: {
          [TABLE]: { Keys: chunk.map((sk) => ({ pk, sk })) },
        },
      }),
    );
    out.push(...((res.Responses?.[TABLE] ?? []) as T[]));
  }
  return out;
}

export async function loadCampaignDetails(opts: { where?: CampaignWhere; limit?: number; skip?: number } = {}): Promise<CampaignDetail[]> {
  let rows: Campaign[];
  if (opts.where?.ids) {
    const found = await Promise.all(opts.where.ids.map((id) => campaigns.byId(id)));
    rows = found.filter((c): c is Campaign => !!c);
  } else if (opts.where?.id) {
    const one = await campaigns.byId(opts.where.id);
    rows = one ? [one] : [];
  } else {
    const where = opts.where ?? {};
    rows = await campaigns.all();
    if (where.sponsorId) rows = rows.filter((r) => r.sponsorId === where.sponsorId);
    if (where.startDate) rows = rows.filter((r) => r.startDate <= where.startDate!);
    if (where.endDate) rows = rows.filter((r) => r.endDate >= where.endDate!);
    // Newest first (createdAt desc, then id desc) to mirror the old sort.
    rows.sort((a, b) => (b.createdAt > a.createdAt ? 1 : b.createdAt < a.createdAt ? -1 : b.id > a.id ? 1 : -1));
  }
  if (opts.skip) rows = rows.slice(opts.skip);
  if (opts.limit !== undefined) rows = rows.slice(0, opts.limit);
  if (rows.length === 0) return [];

  const stateIds = uniq(rows.flatMap((r) => r.stateIds));
  const districtIds = uniq(rows.flatMap((r) => r.districtIds));
  const channelIds = uniq(rows.flatMap((r) => r.channelIds));
  const sponsorIds = uniq(rows.map((r) => r.sponsorId));

  const [stateRows, districtRows, channelRows, cdRows, sponsorRows] = await Promise.all([
    stateIds.length ? getMany<State>("state", stateIds) : Promise.resolve([] as State[]),
    districtIds.length ? getMany<District>("district", districtIds) : Promise.resolve([] as District[]),
    channelIds.length ? getMany<Channel>("channel", channelIds) : Promise.resolve([] as Channel[]),
    channelIds.length ? Promise.all(channelIds.map((cid) => channelDistricts.byChannel(cid))) : Promise.resolve([]),
    sponsorIds.length ? getMany<Sponsor>("sponsor", sponsorIds) : Promise.resolve([] as Sponsor[]),
  ]);

  const stateMap = new Map(stateRows.map((s) => [s.id, s.name]));
  const districtMap = new Map(districtRows.map((d) => [d.id, d.name]));
  const channelMap = new Map(channelRows.map((c) => [c.id, c]));
  const sponsorMap = new Map(sponsorRows.map((s) => [s.id, s.name]));
  const cdMap = new Map<string, string[]>();
  for (const linkRows of cdRows) {
    const cid = linkRows[0]?.channelId;
    if (cid) cdMap.set(cid, linkRows.map((r) => r.districtId));
  }
  const today = todayStr();
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    sponsorId: r.sponsorId,
    sponsorName: sponsorMap.get(r.sponsorId) ?? "",
    startDate: r.startDate,
    endDate: r.endDate,
    slot: r.slot,
    status: statusOf(r.startDate, r.endDate, today),
    stateIds: r.stateIds,
    districtIds: r.districtIds,
    channelIds: r.channelIds,
    states: r.stateIds.map((id) => stateMap.get(id)).filter((x): x is string => !!x),
    districts: r.districtIds.map((id) => districtMap.get(id)).filter((x): x is string => !!x),
    channels: r.channelIds
      .map((id) => channelMap.get(id))
      .filter((c): c is Channel => !!c)
      .map((c) => ({
        id: c.id,
        name: c.name,
        operatorName: c.operatorName,
        active: c.active,
        districts: (cdMap.get(c.id) ?? [])
          .map((did) => districtMap.get(did))
          .filter((x): x is string => !!x)
          .sort(),
      })),
  }));
}
