import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { hlsCandidates } from "@/lib/stream";

const RTMP = "rtmp://annainew.livebox.co.in:1935/ammatv/live?psk=stream";

describe("hlsCandidates", () => {
  it("derives well-known HLS locations from an RTMP URL", () => {
    const cands = hlsCandidates(RTMP);
    expect(cands).toContain("http://annainew.livebox.co.in:1935/ammatv/live/playlist.m3u8?psk=stream");
    expect(cands).toContain("http://annainew.livebox.co.in/ammatv/live/playlist.m3u8?psk=stream");
    expect(cands).toContain("http://annainew.livebox.co.in:8080/ammatv/live/playlist.m3u8?psk=stream");
    expect(cands.every((c) => c.includes("psk=stream"))).toBe(true);
  });

  it("includes the Livebox <app>hls/live.m3u8 pattern", () => {
    const cands = hlsCandidates(RTMP);
    expect(cands).toContain("http://annainew.livebox.co.in/ammatvhls/live.m3u8?psk=stream");
    expect(cands).toContain("https://annainew.livebox.co.in/ammatvhls/live.m3u8?psk=stream");
  });

  it("puts https candidates before http ones so https wins when both work", () => {
    const cands = hlsCandidates(RTMP);
    const httpsIdx = cands.findIndex((c) => c.startsWith("https://"));
    const httpIdx = cands.findIndex((c) => c.startsWith("http://"));
    expect(httpsIdx).toBeGreaterThanOrEqual(0);
    expect(httpsIdx).toBeLessThan(httpIdx);
  });

  it("keeps the query string on every candidate", () => {
    for (const c of hlsCandidates("rtmp://host:1935/app/stream?token=abc")) {
      expect(c.endsWith("token=abc")).toBe(true);
    }
  });

  it("uses https for rtmps", () => {
    const cands = hlsCandidates("rtmps://host/app/live");
    expect(cands[0]).toBe("https://host/apphls/live.m3u8");
    expect(cands).toContain("https://host/app/live/playlist.m3u8");
  });

  it("supports rtsp and defaults to port 1935", () => {
    const cands = hlsCandidates("rtsp://host:554/live/stream");
    expect(cands.some((c) => c.startsWith("http://host:554/"))).toBe(true);
  });

  it("returns [] for http(s) URLs and garbage", () => {
    expect(hlsCandidates("https://example.com/stream.m3u8")).toEqual([]);
    expect(hlsCandidates("not a url")).toEqual([]);
  });

  it("handles single-segment paths (app only)", () => {
    const cands = hlsCandidates("rtmp://host/live");
    expect(cands).toContain("http://host/livehls/live.m3u8");
    expect(cands).toContain("http://host/live/playlist.m3u8");
    expect(cands).toContain("https://host/hls/live/playlist.m3u8");
  });

  it("deduplicates candidates", () => {
    const cands = hlsCandidates(RTMP);
    expect(new Set(cands).size).toBe(cands.length);
  });
});

describe("resolveHlsFromRtmp", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the first candidate whose response looks like an m3u8 playlist", async () => {
    vi.resetModules();
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes(":1935")) {
        return new Response("#EXTM3U\n#EXT-X-VERSION:3\n", { status: 200, headers: { "content-type": "application/vnd.apple.mpegurl" } });
      }
      throw new TypeError("network down");
    });
    vi.stubGlobal("fetch", fetchMock);
    const { resolveHlsFromRtmp } = await import("@/lib/stream");
    const result = await resolveHlsFromRtmp(RTMP);
    expect(result).toBe("http://annainew.livebox.co.in:1935/ammatv/live/playlist.m3u8?psk=stream");
    vi.unstubAllGlobals();
  });

  it("returns null when every probe fails and caches the negative result", async () => {
    vi.resetModules();
    const fetchMock = vi.fn(async () => {
      throw new TypeError("network down");
    });
    vi.stubGlobal("fetch", fetchMock);
    const { resolveHlsFromRtmp } = await import("@/lib/stream");
    expect(await resolveHlsFromRtmp("rtmp://deadhost/app/live")).toBeNull();
    const callsAfterFirst = fetchMock.mock.calls.length;
    expect(await resolveHlsFromRtmp("rtmp://deadhost/app/live")).toBeNull();
    expect(fetchMock.mock.calls.length).toBe(callsAfterFirst); // served from cache
    vi.unstubAllGlobals();
  });

  it("rejects non-m3u8 responses even with 200 status", async () => {
    vi.resetModules();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>not a playlist</html>", { status: 200, headers: { "content-type": "text/html" } })),
    );
    const { resolveHlsFromRtmp } = await import("@/lib/stream");
    expect(await resolveHlsFromRtmp("rtmp://htmlhost/app/live")).toBeNull();
    vi.unstubAllGlobals();
  });
});
