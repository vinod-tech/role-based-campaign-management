import "server-only";
import { channelDistricts, channelMsos, channels, districts, msos, states } from "@/db/entities";
import type { Channel, ChannelDistrict, ChannelMso, District, Mso, State } from "@/db/schema";
import type { ChannelListRow } from "./types";

/** Channel list/detail rows with their district + MSO coverage resolved.
 * Replaces the Mongo aggregate pipeline with plain queries + in-memory joins. */
export async function listChannels(where: Partial<Channel> & { ids?: string[] } = {}, limit?: number, skip = 0): Promise<ChannelListRow[]> {
  let rows: Channel[] = await channels.all();
  if (where.ids) {
    const idSet = new Set(where.ids);
    rows = rows.filter((r) => idSet.has(r.id));
  }
  if (where.id) rows = rows.filter((r) => r.id === where.id);
  if (where.name) rows = rows.filter((r) => r.name === where.name);
  if (where.stateId !== undefined) rows = rows.filter((r) => r.stateId === where.stateId);
  if (where.active !== undefined) rows = rows.filter((r) => r.active === where.active);
  // Newest first to mirror the old { _id: -1 } sort.
  rows.sort((a, b) => (b.createdAt > a.createdAt ? 1 : b.createdAt < a.createdAt ? -1 : b.id > a.id ? 1 : -1));
  if (skip) rows = rows.slice(skip);
  if (limit !== undefined) rows = rows.slice(0, limit);
  if (rows.length === 0) return [];

  const channelIds = rows.map((r) => r.id);
  const [cdRows, cmRows] = await Promise.all([
    Promise.all(channelIds.map((cid) => channelDistricts.byChannel(cid))),
    Promise.all(channelIds.map((cid) => channelMsos.byChannel(cid))),
  ]);
  const cdFlat = cdRows.flat() as ChannelDistrict[];
  const cmFlat = cmRows.flat() as ChannelMso[];

  const districtIds = [...new Set(cdFlat.map((x) => x.districtId))];
  const msoIds = [...new Set(cmFlat.map((x) => x.msoId))];
  const [districtRows, msoRows] = await Promise.all([
    Promise.all(districtIds.map((id) => districts.byId(id))),
    Promise.all(msoIds.map((id) => msos.byId(id))),
  ]);
  const districtMap = new Map(districtRows.filter((d): d is District => !!d).map((d) => [d.id, d.name]));
  const msoMap = new Map(msoRows.filter((m): m is Mso => !!m).map((m) => [m.id, m.name]));

  const stateIds = [...new Set(rows.map((r) => r.stateId).filter((x): x is string => !!x))];
  const stateRows = await Promise.all(stateIds.map((id) => states.byId(id)));
  const stateMap = new Map(stateRows.filter((s): s is State => !!s).map((s) => [s.id, s.name]));

  const cdByChannel = new Map<string, string[]>(channelIds.map((cid) => [cid, []]));
  for (const x of cdFlat) cdByChannel.get(x.channelId)?.push(x.districtId);
  const cmByChannel = new Map<string, string[]>(channelIds.map((cid) => [cid, []]));
  for (const x of cmFlat) cmByChannel.get(x.channelId)?.push(x.msoId);

  return rows.map((r) => {
    const dIds = [...new Set(cdByChannel.get(r.id) ?? [])];
    const mIds = [...new Set(cmByChannel.get(r.id) ?? [])];
    return {
      id: r.id,
      name: r.name,
      url: r.url,
      operatorName: r.operatorName,
      operatorContact: r.operatorContact,
      operatorEmail: r.operatorEmail,
      stateId: r.stateId,
      stateName: r.stateId ? (stateMap.get(r.stateId) ?? null) : null,
      active: r.active,
      districtIds: dIds,
      districtNames: dIds.map((id) => districtMap.get(id) ?? "").filter(Boolean).sort(),
      msoIds: mIds,
      msoNames: mIds.map((id) => msoMap.get(id) ?? "").filter(Boolean).sort(),
    };
  });
}
