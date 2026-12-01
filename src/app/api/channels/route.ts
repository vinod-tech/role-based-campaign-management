import { channelDistricts, channelMsos, channels, districts } from "@/db/entities";
import { requireAdmin } from "@/lib/auth";
import { listChannels } from "@/lib/channels";
import { handle, isId, paging } from "@/lib/http";
import { channelSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: Request) => {
  await requireAdmin();
  const { u, page, pageSize, q, offset } = paging(req);
  const stateId = u.searchParams.get("stateId") ?? "";
  const active = u.searchParams.get("active");

  let rows = await channels.all();
  if (q) {
    const needle = q.toLowerCase();
    const matchedDistricts = (await districts.all()).filter((d) => d.name.toLowerCase().includes(needle));
    const channelIdsByDistrict = new Set<string>();
    for (const d of matchedDistricts) {
      for (const cd of await channelDistricts.byDistrict(d.id)) channelIdsByDistrict.add(cd.channelId);
    }
    rows = rows.filter(
      (r) => r.name.toLowerCase().includes(needle) || (r.operatorName ?? "").toLowerCase().includes(needle) || channelIdsByDistrict.has(r.id),
    );
  }
  if (stateId) {
    if (!isId(stateId)) return Response.json({ items: [], total: 0, page, pageSize });
    rows = rows.filter((r) => r.stateId === stateId);
  }
  if (active === "1") rows = rows.filter((r) => r.active);
  if (active === "0") rows = rows.filter((r) => !r.active);

  const total = rows.length;
  const pageRows = rows.slice(offset, offset + pageSize);
  const details = await listChannels({ ids: pageRows.map((r) => r.id) });
  return Response.json({ items: details, total, page, pageSize });
});

export const POST = handle(async (req: Request) => {
  await requireAdmin();
  const body = channelSchema.parse(await req.json());
  const { districtIds, msoIds, ...fields } = body;
  const created = await channels.create({
    name: fields.name,
    url: fields.url,
    operatorName: fields.operatorName,
    operatorContact: fields.operatorContact,
    operatorEmail: fields.operatorEmail,
    stateId: fields.stateId,
    active: fields.active,
    createdAt: new Date().toISOString(),
  });
  if (districtIds.length) await Promise.all(districtIds.map((districtId) => channelDistricts.create(created.id, districtId)));
  if (msoIds.length) await Promise.all(msoIds.map((msoId) => channelMsos.create(created.id, msoId)));
  return Response.json({ id: created.id }, { status: 201 });
});