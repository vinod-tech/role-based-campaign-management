// Replaces state & district master data in the DynamoDB table from CSV files.
// CSV ids are converted to 24-char hex (deterministic) so re-runs are idempotent
// and the state_id references in District.csv keep working.
// Usage:
//   set AWS_REGION / AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / DYNAMODB_TABLE
//   npx tsx scripts/import-locations.ts d:\Ad_Data\State.csv d:\Ad_Data\District.csv
import { readFileSync } from "node:fs";

async function run() {
  const [stateCsvPath, districtCsvPath] = process.argv.slice(2);
  if (!stateCsvPath || !districtCsvPath) {
    console.error("usage: tsx scripts/import-locations.ts <State.csv> <District.csv>");
    process.exit(1);
  }
  const { ensureTable, store } = await import("../src/db/index");

  await ensureTable();
  console.log(`[import] table: ${store.TABLE}`);

  // --- parse CSVs (tolerates commas inside quoted names) ---
  const parseCsv = (path: string): string[][] =>
    readFileSync(path, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
      .map((l) => l.split(",").map((f) => f.trim().replace(/^"|"$/g, "")));

  const stateRows = parseCsv(stateCsvPath);
  const districtRows = parseCsv(districtCsvPath);

  const stateHeader = (stateRows[0] ?? []).map((h) => h.toLowerCase());
  const districtHeader = (districtRows[0] ?? []).map((h) => h.toLowerCase());
  if (!stateHeader.includes("id") || !stateHeader.includes("name")) throw new Error("State.csv must have id,name columns");
  if (!districtHeader.includes("id") || !districtHeader.includes("name") || !districtHeader.includes("state_id")) {
    throw new Error("District.csv must have id,name,state_id columns");
  }

  const stateData = stateRows.slice(1);
  const districtData = districtRows.slice(1);

  /** CSV numeric id -> 24-char hex id (e.g. "1" -> "000000000000000000000001"). */
  const toId = (csvId: string): string => BigInt(csvId).toString(16).padStart(24, "0");

  const stateIdByCsv = new Map<string, string>();
  for (const row of stateData) {
    const id = row[0];
    const name = row.slice(1).join(",");
    if (!id || !name) continue;
    stateIdByCsv.set(id, toId(id));
  }

  // --- delete existing states & districts ---
  const oldStates = await store.byType<{ pk: string; sk: string }>("state");
  const oldDistricts = await store.byType<{ pk: string; sk: string }>("district");
  console.log(`[import] deleting ${oldStates.length} states and ${oldDistricts.length} districts...`);
  await store.batchDelete([...oldStates, ...oldDistricts].map((r) => ({ pk: r.pk, sk: r.sk })));

  // --- insert CSV data ---
  const stateItems = stateData
    .filter((row) => stateIdByCsv.has(row[0]))
    .map((row) => {
      const id = stateIdByCsv.get(row[0])!;
      return { pk: "state", sk: id, id, name: row.slice(1).join(",") };
    });

  const districtItems: Record<string, unknown>[] = [];
  let skipped = 0;
  for (const row of districtData) {
    const id = row[0];
    const stateCsvId = row[row.length - 1];
    const name = row.slice(1, row.length - 1).join(",");
    const stateId = stateIdByCsv.get(stateCsvId);
    if (!id || !name || !stateId) {
      skipped++;
      continue;
    }
    const hexId = toId(id);
    districtItems.push({ pk: "district", sk: hexId, id: hexId, name, stateId });
  }

  await store.batchPut(stateItems);
  await store.batchPut(districtItems);
  console.log(`[import] inserted ${stateItems.length} states and ${districtItems.length} districts (${skipped} rows skipped)`);

  // --- verify ---
  const states = await store.byType<{ id: string; name: string }>("state");
  const districts = await store.byType<{ id: string; name: string; stateId: string }>("district");
  console.log(`[import] table now has ${states.length} states, ${districts.length} districts`);

  // --- dangling reference report (seeded MSOs/channels/campaigns may point at removed ids) ---
  const stateIds = new Set(states.map((s) => s.id));
  const districtIds = new Set(districts.map((d) => d.id));
  const [msos, channels, campaigns] = await Promise.all([
    store.byType<{ stateId: string; districtId: string }>("mso"),
    store.byType<{ stateId: string | null }>("channel"),
    store.byType<{ stateIds: string[]; districtIds: string[] }>("campaign"),
  ]);
  const danglingMsos = msos.filter((m) => !stateIds.has(m.stateId) || !districtIds.has(m.districtId)).length;
  const danglingChannels = channels.filter((c) => c.stateId && !stateIds.has(c.stateId)).length;
  const danglingCampaigns = campaigns.filter(
    (c) => c.stateIds.some((x) => !stateIds.has(x)) || c.districtIds.some((x) => !districtIds.has(x)),
  ).length;
  console.log(
    `[import] dangling references -> msos: ${danglingMsos}, channels(with missing state): ${danglingChannels}, campaigns: ${danglingCampaigns}`,
  );
  if (danglingMsos || danglingChannels || danglingCampaigns) {
    console.log("[import] note: seeded MSOs/channels/campaigns still reference the OLD state/district ids.");
    console.log("[import]       ask the assistant to clean them up, or re-import your own MSO/channel data.");
  }
}

run().catch((e) => {
  console.error("[import] failed:", e);
  process.exit(1);
});
