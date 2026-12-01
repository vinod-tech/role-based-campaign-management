import { z } from "zod";
import { campaigns, sponsors, users, newId } from "@/db/entities";
import { requireAdmin } from "@/lib/auth";
import { handle, HttpError, idFrom } from "@/lib/http";
import { hashPassword } from "@/lib/password";
import { sponsorBase } from "@/lib/validation";

export const dynamic = "force-dynamic";

const schema = z.object({
  ...sponsorBase,
  password: z.union([z.literal(""), z.string().min(6, "Password must be at least 6 characters").max(72)]).optional(),
});
type Ctx = { params: Promise<{ id: string }> };

export const PUT = handle(async (req: Request, ctx: Ctx) => {
  await requireAdmin();
  const id = await idFrom(ctx);
  const { username, password, ...fields } = schema.parse(await req.json());
  const exists = await sponsors.byId(id);
  if (!exists) throw new HttpError(404, "Sponsor not found");
  await sponsors.update(id, { name: fields.name, email: fields.email, contactNo: fields.contactNo, contactPerson: fields.contactPerson });
  const name = fields.contactPerson ?? fields.name;
  const userPatch: Record<string, unknown> = { username, name };
  if (password) userPatch.passwordHash = hashPassword(password);
  const sponsorUsers = await users.bySponsor(id);
  if (sponsorUsers.length) {
    await users.update(sponsorUsers[0].id, userPatch);
  } else {
    await users.createLogin({
      id: newId(),
      username,
      passwordHash: hashPassword(password || "changeme123"),
      name,
      role: "sponsor",
      sponsorId: id,
    });
  }
  return Response.json({ ok: true });
});

export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  await requireAdmin();
  const id = await idFrom(ctx);
  // Cascade: sponsor's login and all of their campaigns.
  const sponsorUsers = await users.bySponsor(id);
  await Promise.all(sponsorUsers.map((u) => users.delete(u.id)));
  const sponsorCampaigns = await campaigns.bySponsor(id);
  await Promise.all(sponsorCampaigns.map((c) => campaigns.delete(c.id)));
  await sponsors.delete(id);
  return Response.json({ ok: true });
});