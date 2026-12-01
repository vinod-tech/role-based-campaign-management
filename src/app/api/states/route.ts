import { z } from "zod";
import { districts, states } from "@/db/entities";
import { requireAdmin } from "@/lib/auth";
import { handle, paging } from "@/lib/http";

export const dynamic = "force-dynamic";

const stateSchema = z.object({ name: z.string().trim().min(2, "Name is too short").max(80) });

export const GET = handle(async (req: Request) => {
  await requireAdmin();
  const { page, pageSize, q, offset } = paging(req);
  let rows = await states.all();
  if (q) rows = rows.filter((s) => s.name.toLowerCase().includes(q.toLowerCase()));
  rows.sort((a, b) => a.name.localeCompare(b.name));
  const total = rows.length;
  const pageRows = rows.slice(offset, offset + pageSize);
  const allDistricts = await districts.all();
  const countByState = new Map<string, number>();
  for (const d of allDistricts) countByState.set(d.stateId, (countByState.get(d.stateId) ?? 0) + 1);
  const items = pageRows.map((s) => ({ id: s.id, name: s.name, districtCount: countByState.get(s.id) ?? 0 }));
  return Response.json({ items, total, page, pageSize });
});

export const POST = handle(async (req: Request) => {
  await requireAdmin();
  const body = stateSchema.parse(await req.json());
  const created = await states.create({ name: body.name });
  return Response.json({ id: created.id, name: created.name }, { status: 201 });
});