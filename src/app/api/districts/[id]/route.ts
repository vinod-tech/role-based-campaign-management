import { z } from "zod";
import { campaigns, channelDistricts, districts, msos } from "@/db/entities";
import { requireAdmin } from "@/lib/auth";
import { handle, HttpError, idFrom } from "@/lib/http";
import { idSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

const schema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(80),
  stateId: idSchema,
});
type Ctx = { params: Promise<{ id: string }> };

export const PUT = handle(async (req: Request, ctx: Ctx) => {
  await requireAdmin();
  const id = await idFrom(ctx);
  const body = schema.parse(await req.json());
  const exists = await districts.byId(id);
  if (!exists) throw new HttpError(404, "District not found");
  await districts.update(id, { name: body.name, stateId: body.stateId });
  return Response.json({ id, name: body.name, stateId: body.stateId });
});

export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  await requireAdmin();
  const id = await idFrom(ctx);
  // Cascade: MSOs in the district and channel coverage links to it.
  const msoRows = await msos.byDistrict(id);
  await Promise.all(msoRows.map((m) => msos.delete(m.id)));
  await channelDistricts.deleteForDistrict(id);
  const all = await campaigns.all();
  const affected = all.filter((c) => c.districtIds.includes(id));
  await Promise.all(affected.map((c) => campaigns.update(c.id, { districtIds: c.districtIds.filter((x) => x !== id) })));
  await districts.delete(id);
  return Response.json({ ok: true });
});