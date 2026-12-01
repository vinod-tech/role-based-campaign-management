import { z } from "zod";
import { campaigns, sponsors, users, newId } from "@/db/entities";
import { requireAdmin } from "@/lib/auth";
import { handle, paging } from "@/lib/http";
import { hashPassword } from "@/lib/password";
import { sponsorBase } from "@/lib/validation";

export const dynamic = "force-dynamic";

const createSchema = z.object({ ...sponsorBase, password: z.string().min(6, "Password must be at least 6 characters").max(72) });

export const GET = handle(async (req: Request) => {
  await requireAdmin();
  const { page, pageSize, q, offset } = paging(req);
  let rows = await sponsors.all();
  if (q) {
    const needle = q.toLowerCase();
    const matchedUsers = (await users.all()).filter((u) => u.username.toLowerCase().includes(needle));
    const sponsorIds = new Set(matchedUsers.map((u) => u.sponsorId).filter((x): x is string => !!x));
    rows = rows.filter(
      (s) =>
        s.name.toLowerCase().includes(needle) ||
        (s.contactPerson ?? "").toLowerCase().includes(needle) ||
        (s.contactNo ?? "").toLowerCase().includes(needle) ||
        (s.email ?? "").toLowerCase().includes(needle) ||
        sponsorIds.has(s.id),
    );
  }
  rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : b.id > a.id ? 1 : -1));
  const total = rows.length;
  const pageRows = rows.slice(offset, offset + pageSize);
  const [allUsers, allCampaigns] = await Promise.all([users.all(), campaigns.all()]);
  const usernameBySponsor = new Map<string, string>();
  for (const u of allUsers) if (u.sponsorId) usernameBySponsor.set(u.sponsorId, u.username);
  const campaignCount = new Map<string, number>();
  for (const c of allCampaigns) campaignCount.set(c.sponsorId, (campaignCount.get(c.sponsorId) ?? 0) + 1);
  const items = pageRows.map((s) => ({
    id: s.id,
    name: s.name,
    username: usernameBySponsor.get(s.id) ?? null,
    email: s.email,
    contactNo: s.contactNo,
    contactPerson: s.contactPerson,
    campaignCount: campaignCount.get(s.id) ?? 0,
  }));
  return Response.json({ items, total, page, pageSize });
});

export const POST = handle(async (req: Request) => {
  await requireAdmin();
  const { username, password, ...fields } = createSchema.parse(await req.json());
  const created = await sponsors.create({
    name: fields.name,
    email: fields.email,
    contactNo: fields.contactNo,
    contactPerson: fields.contactPerson,
    createdAt: new Date().toISOString(),
  });
  await users.createLogin({
    id: newId(),
    username,
    passwordHash: hashPassword(password),
    name: fields.contactPerson ?? fields.name,
    role: "sponsor",
    sponsorId: created.id,
  });
  return Response.json({ id: created.id }, { status: 201 });
});