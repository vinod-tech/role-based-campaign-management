import "server-only";
import { campaigns, channels } from "@/db/entities";
import { requireUser } from "@/lib/auth";
import { fmtDate, statusOf } from "@/lib/date";
import { HttpError, isId } from "@/lib/http";
import type { Campaign, Channel } from "@/db/schema";

/** Shared gate for playback: the user may only play a channel that belongs
 * to their own running campaign (admins bypass dates). */
export async function authorizePlay(campaignId: string, channelId: string): Promise<{ campaign: Campaign; channel: Channel }> {
  const user = await requireUser();
  if (!campaignId || !channelId) throw new HttpError(400, "campaignId and channelId are required");
  if (!isId(campaignId) || !isId(channelId)) throw new HttpError(400, "Invalid id");

  const campaign = await campaigns.byId(campaignId);
  if (!campaign) throw new HttpError(404, "Campaign not found");
  if (user.role !== "admin") {
    if (campaign.sponsorId !== user.sponsorId) throw new HttpError(403, "This campaign is not assigned to you.");
    const status = statusOf(campaign.startDate, campaign.endDate);
    if (status !== "running") {
      throw new HttpError(
        403,
        status === "upcoming"
          ? `This campaign starts on ${fmtDate(campaign.startDate)}. Playback unlocks then.`
          : `This campaign ended on ${fmtDate(campaign.endDate)}. Playback is no longer available.`,
      );
    }
  }
  if (!campaign.channelIds.includes(channelId)) throw new HttpError(403, "This channel is not part of the campaign.");

  const channel = await channels.byId(channelId);
  if (!channel) throw new HttpError(404, "Channel not found");
  if (!channel.active) throw new HttpError(409, "This channel is currently inactive.");
  return { campaign, channel };
}
