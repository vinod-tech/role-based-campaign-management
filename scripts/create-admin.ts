// Adds (or resets) the admin user in the DynamoDB table.
// Usage: npx tsx scripts/create-admin.ts [username] [password]
// Defaults: admin / admin123
import { users } from "../src/db/entities";
import { hashPassword } from "../src/lib/password";

async function run() {
  const username = process.argv[2] ?? "admin";
  const password = process.argv[3] ?? "admin123";
  const name = process.argv[4] ?? "Vinod T";

  const existing = await users.byUsername(username);
  if (existing) {
    await users.update(existing.id, { passwordHash: hashPassword(password), name, role: "admin", sponsorId: null });
    console.log(`[admin] updated existing user "${username}" (id ${existing.id}) -> role=admin`);
    return;
  }

  const { newId } = await import("../src/db/entities");
  const id = newId();
  await users.createLogin({
    id,
    username,
    passwordHash: hashPassword(password),
    name,
    role: "admin",
    sponsorId: null,
  });
  console.log(`[admin] created admin user "${username}" (id ${id}) with password "${password}"`);
}

run().catch((e) => {
  console.error("[admin] failed:", e);
  process.exit(1);
});
