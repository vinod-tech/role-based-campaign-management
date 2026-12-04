import { authorizePlay } from "@/lib/play";
import { handle } from "@/lib/http";
import { resolveHlsFromRtmp, upgradeToHttps } from "@/lib/stream";

export const dynamic = "force-dynamic";

// Returns the stream URL only when the user may play the channel for this campaign:
// sponsors -> own campaign, assigned channel, and only between start and end date.
// RTMP/RTSP channels are resolved to an HLS playlist when the server exposes one,
// and stored http:// HLS URLs are upgraded to https when the server supports it
// (an https app origin cannot embed http:// streams).
export const GET = handle(async (req: Request) => {
  const u = new URL(req.url);
  const { campaign, channel } = await authorizePlay(u.searchParams.get("campaignId") ?? "", u.searchParams.get("channelId") ?? "");

  let url = channel.url;
  if (/^(rtmp|rtmps|rtsp):/i.test(url)) {
    const hls = await resolveHlsFromRtmp(url);
    if (hls) url = hls;
  }
  if (/^http:\/\//i.test(url)) {
    url = await upgradeToHttps(url);
  }
  return Response.json({ name: channel.name, url, campaignName: campaign.name, endDate: campaign.endDate });
});