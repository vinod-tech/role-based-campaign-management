/**
 * Probe script: resolve an RTMP URL to its browser-playable HLS playlist.
 * Mirrors the app logic: https candidates first; an http result is only used
 * when no https candidate answers.
 *
 * Usage: npx tsx scripts/probe-hls.ts "rtmp://host:1935/app/stream?psk=token"
 */
import { hlsCandidates } from "../src/lib/stream";

const url = process.argv[2];
if (!url) {
  console.error("Usage: npx tsx scripts/probe-hls.ts <rtmp-url>");
  process.exit(1);
}

async function main() {
  const candidates = hlsCandidates(url);
  console.log("Probing", candidates.length, "candidate HLS locations...");
  for (const c of candidates) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 4000);
    try {
      const res = await fetch(c, { signal: ac.signal });
      const type = res.headers.get("content-type") ?? "";
      const head = res.ok ? (await res.text()).slice(0, 7) : "";
      const ok = res.ok && (type.includes("mpegurl") || head.startsWith("#EXTM3U"));
      console.log(`${ok ? "FOUND" : "  miss"}  ${c}  (${res.status} ${type || "-"})`);
      if (ok) {
        console.log("\nBrowser-playable HLS URL:\n  " + c);
        process.exit(0);
      }
    } catch {
      console.log(`  miss   ${c}  (unreachable)`);
    } finally {
      clearTimeout(timer);
    }
  }
  console.log("\nNo HLS playlist found at any well-known location.");
  process.exit(2);
}

void main();
