import { z } from "zod";
import { districts, msos, states } from "@/db/entities";
import { requireAdmin } from "@/lib/auth";
import { handle, isId, paging } from "@/lib/http";
import { idSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

const schema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(80),
  stateId: idSchema,
  districtId: idSchema,
  noBox: z.coerce.number().int().min(0, "Must be 0 or more").max(100000000).default(0),
});

export const GET = handle(async (req: Request) => {
  await requireAdmin();
  const { u, page, pageSize, q, offset } = paging(req);
  const stateId = u.searchParams.get("stateId") ?? "";

  let rows = await msos.all();
  if (q) {
    const needle = q.toLowerCase();
    const [matchedStates, matchedDistricts] = await Promise.all([
      states.all().then((s) => s.filter((x) => x.name.toLowerCase().includes(needle))),
      districts.all().then((d) => d.filter((x) => x.name.toLowerCase().includes(needle))),
    ]);
    const stateIds = new Set(matchedStates.map((s) => s.id));
    const districtIds = new Set(matchedDistricts.map((d) => d.id));
    rows = rows.filter((m) => m.name.toLowerCase().includes(needle) || stateIds.has(m.stateId) || districtIds.has(m.districtId));
  }
  if (stateId) {
    if (!isId(stateId)) return Response.json({ items: [], total: 0, page, pageSize });
    rows = rows.filter((m) => m.stateId === stateId);
  }
  const [stateRows, districtRows] = await Promise.all([states.all(), districts.all()]);
  const stateName = new Map(stateRows.map((s) => [s.id, s.name]));
  const districtName = new Map(districtRows.map((d) => [d.id, d.name]));
  rows.sort(
    (a, b) =>
      (stateName.get(a.stateId) ?? "").localeCompare(stateName.get(b.stateId) ?? "") ||
      (districtName.get(a.districtId) ?? "").localeCompare(districtName.get(b.districtId) ?? "") ||
      a.name.localeCompare(b.name),
  );
  const total = rows.length;
  const items = rows.slice(offset, offset + pageSize).map((m) => ({
    id: m.id,
    name: m.name,
    stateId: m.stateId,
    stateName: stateName.get(m.stateId) ?? "",
    districtId: m.districtId,
    districtName: districtName.get(m.districtId) ?? "",
    noBox: m.noBox,
  }));
  return Response.json({ items, total, page, pageSize });
});

export const POST = handle(async (req: Request) => {
  await requireAdmin();
  const body = schema.parse(await req.json());
  const created = await msos.create({ name: body.name, stateId: body.stateId, districtId: body.districtId, noBox: body.noBox });
  return Response.json(
    { id: created.id, name: created.name, stateId: created.stateId, districtId: created.districtId, noBox: created.noBox },
    { status: 201 },
  );
});