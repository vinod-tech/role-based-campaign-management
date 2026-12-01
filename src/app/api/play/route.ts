import { campaigns, channels } from "@/db/entities";
import { requireUser } from "@/lib/auth";
import { fmtDate, statusOf } from "@/lib/date";
import { handle, HttpError, isId } from "@/lib/http";

export const dynamic = "force-dynamic";

// Returns the stream URL only when the user may play the channel for this campaign:
// sponsors -> own campaign, assigned channel, and only between start and end date.
export const GET = handle(async (req: Request) => {
  const user = await requireUser();
  const u = new URL(req.url);
  const campaignId = u.searchParams.get("campaignId") ?? "";
  const channelId = u.searchParams.get("channelId") ?? "";
  if (!campaignId || !channelId) throw new HttpError(400, "campaignId and channelId are required");
  if (!isId(campaignId) || !isId(channelId)) throw new HttpError(400, "Invalid id");

  const c = await campaigns.byId(campaignId);
  if (!c) throw new HttpError(404, "Campaign not found");
  if (user.role !== "admin") {
    if (c.sponsorId !== user.sponsorId) throw new HttpError(403, "This campaign is not assigned to you.");
    const status = statusOf(c.startDate, c.endDate);
    if (status !== "running") {
      throw new HttpError(
        403,
        status === "upcoming"
          ? `This campaign starts on ${fmtDate(c.startDate)}. Playback unlocks then.`
          : `This campaign ended on ${fmtDate(c.endDate)}. Playback is no longer available.`,
      );
    }
  }
  if (!c.channelIds.includes(channelId)) throw new HttpError(403, "This channel is not part of the campaign.");

  const ch = await channels.byId(channelId);
  if (!ch) throw new HttpError(404, "Channel not found");
  if (!ch.active) throw new HttpError(409, "This channel is currently inactive.");
  return Response.json({ name: ch.name, url: ch.url, campaignName: c.name, endDate: c.endDate });
});