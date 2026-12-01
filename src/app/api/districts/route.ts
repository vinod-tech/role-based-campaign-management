import { z } from "zod";
import { districts, states } from "@/db/entities";
import { requireAdmin } from "@/lib/auth";
import { handle, isId, paging } from "@/lib/http";
import { idSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

const schema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(80),
  stateId: idSchema,
});

export const GET = handle(async (req: Request) => {
  await requireAdmin();
  const { u, page, pageSize, q, offset } = paging(req);
  const stateId = u.searchParams.get("stateId") ?? "";

  let rows = await districts.all();
  if (q) {
    const needle = q.toLowerCase();
    const matchedStates = (await states.all()).filter((s) => s.name.toLowerCase().includes(needle));
    const stateIds = new Set(matchedStates.map((s) => s.id));
    rows = rows.filter((d) => d.name.toLowerCase().includes(needle) || stateIds.has(d.stateId));
  }
  if (stateId) {
    if (!isId(stateId)) return Response.json({ items: [], total: 0, page, pageSize });
    rows = rows.filter((d) => d.stateId === stateId);
  }
  const stateRows = await states.all();
  const stateName = new Map(stateRows.map((s) => [s.id, s.name]));
  rows.sort((a, b) => (stateName.get(a.stateId) ?? "").localeCompare(stateName.get(b.stateId) ?? "") || a.name.localeCompare(b.name));
  const total = rows.length;
  const items = rows.slice(offset, offset + pageSize).map((d) => ({
    id: d.id,
    name: d.name,
    stateId: d.stateId,
    stateName: stateName.get(d.stateId) ?? "",
  }));
  return Response.json({ items, total, page, pageSize });
});

export const POST = handle(async (req: Request) => {
  await requireAdmin();
  const body = schema.parse(await req.json());
  const created = await districts.create({ name: body.name, stateId: body.stateId });
  return Response.json({ id: created.id, name: created.name, stateId: created.stateId }, { status: 201 });
});