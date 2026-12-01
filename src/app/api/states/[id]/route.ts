import { z } from "zod";
import { campaigns, channelDistricts, channels, districts, msos, states } from "@/db/entities";
import { requireAdmin } from "@/lib/auth";
import { handle, HttpError, idFrom } from "@/lib/http";

export const dynamic = "force-dynamic";

const schema = z.object({ name: z.string().trim().min(2, "Name is too short").max(80) });
type Ctx = { params: Promise<{ id: string }> };

export const PUT = handle(async (req: Request, ctx: Ctx) => {
  await requireAdmin();
  const id = await idFrom(ctx);
  const body = schema.parse(await req.json());
  const exists = await states.byId(id);
  if (!exists) throw new HttpError(404, "State not found");
  await states.update(id, { name: body.name });
  return Response.json({ id, name: body.name });
});

export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  await requireAdmin();
  const id = await idFrom(ctx);
  // Cascade: districts under the state, MSOs under those districts, and
  // channel coverage links pointing at the removed districts.
  const dRows = await districts.byState(id);
  const dIds = dRows.map((d) => d.id);
  if (dIds.length) {
    await Promise.all(dIds.flatMap((did) => [msos.byDistrict(did).then((rows) => Promise.all(rows.map((m) => msos.delete(m.id)))), channelDistricts.deleteForDistrict(did)]));
    await Promise.all(dIds.map((did) => districts.delete(did)));
  }
  const allChannels = await channels.all();
  const affected = allChannels.filter((c) => c.stateId === id);
  await Promise.all(affected.map((c) => channels.update(c.id, { stateId: null })));
  const allCampaigns = await campaigns.all();
  const affectedCampaigns = allCampaigns.filter((c) => c.stateIds.includes(id));
  await Promise.all(affectedCampaigns.map((c) => campaigns.update(c.id, { stateIds: c.stateIds.filter((x) => x !== id) })));
  await states.delete(id);
  return Response.json({ ok: true });
});