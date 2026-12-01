import { campaigns } from "@/db/entities";
import { requireAdmin, requireUser } from "@/lib/auth";
import { loadCampaignDetails } from "@/lib/campaigns";
import { handle, HttpError, idFrom } from "@/lib/http";
import { campaignSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const id = await idFrom(ctx);
  const [c] = await loadCampaignDetails({ where: { id } });
  if (!c) throw new HttpError(404, "Campaign not found");
  if (user.role !== "admin" && c.sponsorId !== user.sponsorId) throw new HttpError(403, "You do not have access to this campaign.");
  return Response.json(c);
});

export const PUT = handle(async (req: Request, ctx: Ctx) => {
  await requireAdmin();
  const id = await idFrom(ctx);
  const body = campaignSchema.parse(await req.json());
  const exists = await campaigns.byId(id);
  if (!exists) throw new HttpError(404, "Campaign not found");
  await campaigns.update(id, {
    name: body.name,
    sponsorId: body.sponsorId,
    startDate: body.startDate,
    endDate: body.endDate,
    slot: body.slot,
    stateIds: body.stateIds,
    districtIds: body.districtIds,
    channelIds: body.channelIds,
  });
  return Response.json({ id });
});

export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  await requireAdmin();
  const id = await idFrom(ctx);
  await campaigns.delete(id);
  return Response.json({ ok: true });
});