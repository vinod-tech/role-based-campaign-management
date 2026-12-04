/**
 * Check every channel of a campaign for browser playability.
 * Usage: npx tsx scripts/check-campaign-channels.ts ["Campaign Name"]
 */
import { readFileSync } from "node:fs";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand, BatchGetCommand } from "@aws-sdk/lib-dynamodb";
import { hlsCandidates } from "../src/lib/stream";

// Load .env so the script talks to the same table as the dev server.
for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (m && process.env[m[1]] === undefined) {
    let v = m[2].split("#")[0].trim();
    v = v.replace(/^["']+|["']+$/g, "");
    process.env[m[1]] = v;
  }
}

const TABLE = process.env.DYNAMODB_TABLE || "adcast";
const region = process.env.AWS_REGION || process.env.REGION || "us-east-1";
const doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region }), { marshallOptions: { removeUndefinedValues: true } });

const CAMPAIGN_NAME = process.argv[2] ?? "VBJ - Aadi Sale";
const TIMEOUT = 3000;

async function probePlaylist(url: string): Promise<boolean> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT);
  try {
    const res = await fetch(url, { signal: ac.signal, redirect: "follow" });
    if (!res.ok) return false;
    const type = res.headers.get("content-type") ?? "";
    if (/mpegurl|m3u8/i.test(type)) return true;
    const reader = res.body?.getReader();
    if (!reader) return false;
    const { value } = await reader.read();
    await reader.cancel();
    const head = Buffer.from(value ?? []).toString("utf8", 0, 16);
    return head.startsWith("#EXTM3U");
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function probeHttp(url: string): Promise<string> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT);
  try {
    const res = await fetch(url, { signal: ac.signal, redirect: "follow", headers: { Range: "bytes=0-63" } });
    if (!res.ok) return `HTTP ${res.status}`;
    const type = res.headers.get("content-type") ?? "";
    if (/mpegurl|m3u8/i.test(type)) return "PLAYABLE";
    if (/video|octet-stream|mp4/i.test(type)) return "PLAYABLE";
    const reader = res.body?.getReader();
    if (!reader) return `HTTP ${res.status} ${type}`;
    const { value } = await reader.read();
    await reader.cancel();
    const head = Buffer.from(value ?? []).toString("utf8", 0, 16);
    if (head.startsWith("#EXTM3U")) return "PLAYABLE";
    return `HTTP ${res.status} ${type || "unknown type"}`;
  } catch {
    return "UNREACHABLE";
  } finally {
    clearTimeout(timer);
  }
}

type Result = { name: string; url: string; status: string; resolved?: string };

async function checkChannel(name: string, url: string): Promise<Result> {
  if (/^(rtmp|rtmps|rtsp):/i.test(url)) {
    for (const cand of hlsCandidates(url)) {
      if (await probePlaylist(cand)) return { name, url, status: "PLAYABLE", resolved: cand };
    }
    return { name, url, status: "NO HLS FOUND" };
  }
  if (/^https?:/i.test(url)) {
    return { name, url, status: await probeHttp(url) };
  }
  return { name, url, status: "UNSUPPORTED SCHEME" };
}

async function main() {
  const res = await doc.send(
    new QueryCommand({
      TableName: TABLE,
      KeyConditionExpression: "pk = :t",
      ExpressionAttributeValues: { ":t": "campaign" },
    }),
  );
  const campaigns = (res.Items ?? []) as { id: string; name: string; channelIds: string[] }[];
  const campaign = campaigns.find((c) => c.name === CAMPAIGN_NAME);
  if (!campaign) {
    console.error(`Campaign "${CAMPAIGN_NAME}" not found. Campaigns: ${campaigns.map((c) => c.name).join(" | ")}`);
    process.exit(1);
  }
  console.log(`Campaign "${campaign.name}" - ${new Set(campaign.channelIds).size} unique channel(s)\n`);

  const uniqueIds = [...new Set(campaign.channelIds)];
  const keys = uniqueIds.map((sk) => ({ pk: "channel", sk }));
  const items: { sk: string; id: string; name: string; url: string; active: boolean }[] = [];
  for (let i = 0; i < keys.length; i += 100) {
    const r = await doc.send(new BatchGetCommand({ RequestItems: { [TABLE]: { Keys: keys.slice(i, i + 100) } } }));
    items.push(...((r.Responses?.[TABLE] ?? []) as typeof items));
  }
  const byId = new Map(items.map((x) => [x.sk ?? x.id, x]));

  const results: Result[] = [];
  const pending: { name: string; url: string; active: boolean }[] = [];
  for (const id of uniqueIds) {
    const ch = byId.get(id);
    if (!ch) {
      results.push({ name: `(missing channel ${id})`, url: "-", status: "CHANNEL MISSING" });
      continue;
    }
    pending.push(ch);
  }

  // Check with bounded concurrency.
  const CONCURRENCY = 10;
  let index = 0;
  async function worker() {
    while (index < pending.length) {
      const ch = pending[index++];
      const r = await checkChannel(ch.name, ch.url);
      if (!ch.active) r.status += " (channel inactive)";
      results.push(r);
      process.stdout.write(`[${results.length}/${pending.length}] ${r.status === "PLAYABLE" ? "OK " : "!! "} ${ch.name}\n`);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const ok = results.filter((r) => r.status.startsWith("PLAYABLE"));
  const bad = results.filter((r) => !r.status.startsWith("PLAYABLE"));
  console.log(`\n=== SUMMARY: ${ok.length} playable / ${bad.length} not playable ===\n`);

  if (ok.length) {
    console.log("--- Playable ---");
    for (const r of ok) console.log(`OK  ${r.name}\n    ${r.url}\n    -> ${r.resolved ?? r.url}`);
  }
  if (bad.length) {
    console.log("\n--- Not playable ---");
    for (const r of bad) console.log(`!!  ${r.name}  [${r.status}]\n    ${r.url}`);
  }
}

void main();



