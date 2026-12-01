import { campaigns, channelDistricts, channelMsos, channels } from "@/db/entities";
import { requireAdmin } from "@/lib/auth";
import { listChannels } from "@/lib/channels";
import { handle, HttpError, idFrom } from "@/lib/http";
import { channelSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, ctx: Ctx) => {
  await requireAdmin();
  const id = await idFrom(ctx);
  const [row] = await listChannels({ id });
  if (!row) throw new HttpError(404, "Channel not found");
  return Response.json(row);
});

export const PUT = handle(async (req: Request, ctx: Ctx) => {
  await requireAdmin();
  const id = await idFrom(ctx);
  const raw = (await req.json()) as Record<string, unknown>;
  const body = channelSchema.partial().parse(raw);
  const has = (k: string) => k in raw;

  const exists = await channels.byId(id);
  if (!exists) throw new HttpError(404, "Channel not found");

  const patch: Record<string, unknown> = {};
  if (has("name") && body.name !== undefined) patch.name = body.name;
  if (has("url") && body.url !== undefined) patch.url = body.url;
  if (has("operatorName")) patch.operatorName = body.operatorName ?? null;
  if (has("operatorContact")) patch.operatorContact = body.operatorContact ?? null;
  if (has("operatorEmail")) patch.operatorEmail = body.operatorEmail ?? null;
  if (has("stateId") && body.stateId !== undefined) patch.stateId = body.stateId;
  if (has("active") && body.active !== undefined) patch.active = body.active;
  if (Object.keys(patch).length) await channels.update(id, patch);

  if (has("districtIds") && body.districtIds) {
    await channelDistricts.deleteForChannel(id);
    await Promise.all(body.districtIds.map((districtId) => channelDistricts.create(id, districtId)));
  }
  if (has("msoIds") && body.msoIds) {
    await channelMsos.deleteForChannel(id);
    await Promise.all(body.msoIds.map((msoId) => channelMsos.create(id, msoId)));
  }
  return Response.json({ ok: true });
});

export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  await requireAdmin();
  const id = await idFrom(ctx);
  // Remove the channel from every campaign that references it, then delete it.
  const all = await campaigns.all();
  const affected = all.filter((c) => c.channelIds.includes(id));
  await Promise.all(affected.map((c) => campaigns.update(c.id, { channelIds: c.channelIds.filter((x) => x !== id) })));
  await channelDistricts.deleteForChannel(id);
  await channelMsos.deleteForChannel(id);
  await channels.delete(id);
  return Response.json({ ok: true });
});