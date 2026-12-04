import "server-only";

/**
 * RTMP/RTSP streams cannot be played by browsers. Many streaming servers
 * (Wowza, Livebox, Nimble, nginx-rtmp…) also publish the same stream as HLS
 * over HTTP. This module probes the well-known HLS locations for an RTMP URL
 * and returns the first playlist that answers, so the browser player can use
 * it as a fallback.
 */

/** Well-known HLS playlist locations derived from an RTMP/RTSP URL.
 * HTTPS candidates come first so an https app origin never gets an http://
 * stream URL back (mixed content). */
export function hlsCandidates(rtmpUrl: string): string[] {
  let u: URL;
  try {
    u = new URL(rtmpUrl);
  } catch {
    return [];
  }
  const scheme = u.protocol.replace(":", "").toLowerCase();
  if (scheme !== "rtmp" && scheme !== "rtmps" && scheme !== "rtsp") return [];

  const host = u.hostname;
  const port = u.port || (scheme === "rtmps" ? "443" : "1935");
  const q = u.search;
  const segs = u.pathname.split("/").filter(Boolean);
  if (segs.length === 0) return [];
  const app = segs[0];
  const stream = segs.slice(1).join("/");
  const base = stream ? `${app}/${stream}` : app;

  const cands = [
    // Livebox style: "<app>hls" app with live.m3u8
    `https://${host}/${app}hls/${stream || "live"}.m3u8${q}`,
    `http://${host}/${app}hls/${stream || "live"}.m3u8${q}`,
    // Wowza style: HLS on the default ports
    `https://${host}/${base}/playlist.m3u8${q}`,
    `http://${host}:${port}/${base}/playlist.m3u8${q}`,
    `http://${host}/${base}/playlist.m3u8${q}`,
    // Nimble / nginx-rtmp style ports and paths
    `https://${host}:8080/${base}/playlist.m3u8${q}`,
    `http://${host}:8080/${base}/playlist.m3u8${q}`,
    `https://${host}/hls/${base}/playlist.m3u8${q}`,
    `https://${host}/hls/${stream || app}/playlist.m3u8${q}`,
    `https://${host}/${base}.m3u8${q}`,
  ];
  return [...new Set(cands)];
}

type CacheEntry = { value: string | null; at: number };
const cache = new Map<string, CacheEntry>();
const POS_TTL = 60_000; // found playlist: reuse for a minute
const NEG_TTL = 30_000; // nothing found: allow a retry after 30s
const PROBE_TIMEOUT = 2500;

async function probe(url: string): Promise<string | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), PROBE_TIMEOUT);
  try {
    const res = await fetch(url, { signal: ac.signal, redirect: "follow" });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    if (/mpegurl|m3u8/i.test(type)) return url;
    const head = (await res.text()).slice(0, 64);
    return head.startsWith("#EXTM3U") ? url : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Upgrades a stored http:// HLS URL to https when the identical path answers
 * on 443 (an https app origin such as AWS Amplify cannot embed http:// streams —
 * mixed content). Returns the original URL when https is unavailable. */
export async function upgradeToHttps(url: string): Promise<string> {
  if (!/^http:\/\//i.test(url)) return url;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  const hostPart = u.port === "80" ? u.hostname : u.host;
  const httpsUrl = `https://${hostPart}${u.pathname}${u.search}`;
  return (await probe(httpsUrl)) ?? url;
}

/** Returns an HLS playlist URL for an RTMP/RTSP stream, or null when the
 * server does not expose one at any well-known location. https candidates are
 * probed first so an https app origin (e.g. AWS Amplify) gets a URL it can
 * embed without mixed-content blocking. Results are cached briefly so
 * reopening the modal does not re-probe immediately. */
export async function resolveHlsFromRtmp(rtmpUrl: string): Promise<string | null> {
  const hit = cache.get(rtmpUrl);
  if (hit && Date.now() - hit.at < (hit.value ? POS_TTL : NEG_TTL)) return hit.value;

  const candidates = hlsCandidates(rtmpUrl);
  let value: string | null = null;
  if (candidates.length) {
    const found = await Promise.all(candidates.map((c) => probe(c)));
    value = found.find((x): x is string => !!x) ?? null;
  }
  cache.set(rtmpUrl, { value, at: Date.now() });
  return value;
}
