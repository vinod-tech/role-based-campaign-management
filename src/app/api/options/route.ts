import { channelDistricts, channels, districts, msos, sponsors, states } from "@/db/entities";
import { requireAdmin } from "@/lib/auth";
import { handle } from "@/lib/http";
import type { Options } from "@/lib/types";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request) => {
  await requireAdmin();
  const [stateRows, districtRows, msoRows, sponsorRows, channelRows] = await Promise.all([
    states.all(),
    districts.all(),
    msos.all(),
    sponsors.all(),
    channels.all(),
  ]);
  stateRows.sort((a, b) => a.name.localeCompare(b.name));
  districtRows.sort((a, b) => a.name.localeCompare(b.name));
  msoRows.sort((a, b) => a.name.localeCompare(b.name));
  sponsorRows.sort((a, b) => a.name.localeCompare(b.name));
  channelRows.sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));

  const cdRows = await Promise.all(channelRows.map((c) => channelDistricts.byChannel(c.id)));
  const data: Options = {
    states: stateRows.map((s) => ({ id: s.id, name: s.name })),
    districts: districtRows.map((d) => ({ id: d.id, name: d.name, stateId: d.stateId })),
    msos: msoRows.map((m) => ({ id: m.id, name: m.name, stateId: m.stateId, districtId: m.districtId })),
    sponsors: sponsorRows.map((s) => ({ id: s.id, name: s.name })),
    channels: channelRows.map((c, i) => ({
      id: c.id,
      name: c.name,
      stateId: c.stateId,
      active: c.active,
      districtIds: (cdRows[i] ?? []).map((x) => x.districtId),
    })),
  };
  return Response.json(data);
});