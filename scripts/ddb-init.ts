async function main() {
  const { ensureTable, store } = await import("../src/db/index");
  const { seedIfEmpty } = await import("../src/db/seed");
  await ensureTable();
  console.log(`[ddb] table ready: ${store.TABLE}`);
  await seedIfEmpty();
  console.log("[ddb] seed complete");
}

main().catch((e) => {
  console.error("[ddb:init] failed:", e);
  process.exit(1);
});
