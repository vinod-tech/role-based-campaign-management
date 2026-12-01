import { users } from "@/db/entities";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await users.byId("000000000000000000000000");
    return Response.json({ ok: true });
  } catch {
    return Response.json({ ok: false }, { status: 500 });
  }
}
