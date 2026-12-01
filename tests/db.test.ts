import { describe, expect, it, beforeEach } from "vitest";
import { store, ensureTable } from "@/db";
import * as entities from "@/db/entities";
import { seedIfEmpty, resetSeedMemo } from "@/db/seed";

const { campaigns, channelDistricts, channelMsos, districts, msos, sponsors, states, users } = entities;

beforeEach(() => {
  resetSeedMemo();
});

describe("single-table store", () => {
  it("creates the table idempotently", async () => {
    await ensureTable();
    await ensureTable();
    expect(store.TABLE).toBe("adcast");
  });

  it("put/get/update/delete roundtrip", async () => {
    await states.create({ id: "s1", name: "Tamil Nadu" });
    expect(await states.byId("s1")).toMatchObject({ id: "s1", name: "Tamil Nadu" });
    await states.update("s1", { name: "Kerala" });
    expect((await states.byId("s1"))?.name).toBe("Kerala");
    await states.delete("s1");
    expect(await states.byId("s1")).toBeNull();
  });

  it("byType and byParent queries", async () => {
    await districts.create({ id: "d1", name: "Chennai", stateId: "s1" });
    await districts.create({ id: "d2", name: "Coimbatore", stateId: "s1" });
    await districts.create({ id: "d3", name: "Ernakulam", stateId: "s2" });
    expect((await districts.all()).length).toBe(3);
    expect((await districts.byState("s1")).map((d) => d.id).sort()).toEqual(["d1", "d2"]);
  });

  it("channel coverage links resolve from both sides", async () => {
    await channelDistricts.create("c1", "d1");
    await channelDistricts.create("c1", "d2");
    await channelMsos.create("c1", "m1");
    expect((await channelDistricts.byChannel("c1")).map((x) => x.districtId).sort()).toEqual(["d1", "d2"]);
    expect((await channelDistricts.byDistrict("d1")).map((x) => x.channelId)).toEqual(["c1"]);
    expect((await channelMsos.byMso("m1")).map((x) => x.channelId)).toEqual(["c1"]);
    await channelDistricts.deleteForChannel("c1");
    expect(await channelDistricts.byChannel("c1")).toEqual([]);
    expect(await channelDistricts.byDistrict("d2")).toEqual([]);
  });

  it("batchPut handles >25 items", async () => {
    const items = Array.from({ length: 60 }, (_, i) => ({ pk: "state", sk: `bulk${i}`, id: `bulk${i}`, name: `S${i}` }));
    await store.batchPut(items);
    expect((await states.all()).length).toBe(60);
  });
});

describe("seed", () => {
  it("seeds once and is idempotent", async () => {
    await seedIfEmpty();
    const usersFirst = await users.all();
    expect(usersFirst.length).toBe(11); // admin + 10 sponsors
    expect(usersFirst.some((u) => u.username === "admin")).toBe(true);
    const campaignsFirst = await campaigns.all();
    expect(campaignsFirst.length).toBe(16);
    expect((await states.all()).length).toBe(36);
    expect((await districts.all()).length).toBe(91);
    expect((await msos.all()).length).toBeGreaterThan(0);
    expect((await sponsors.all()).length).toBe(10);

    await seedIfEmpty();
    expect((await users.all()).length).toBe(11);
    expect((await campaigns.all()).length).toBe(16);
  });

  it("seeded campaigns reference valid sponsor and channels", async () => {
    await seedIfEmpty();
    const sponsorIds = new Set((await sponsors.all()).map((s) => s.id));
    for (const c of await campaigns.all()) {
      expect(sponsorIds.has(c.sponsorId)).toBe(true);
      expect(c.channelIds.length).toBeGreaterThan(0);
      expect(c.startDate <= c.endDate).toBe(true);
    }
  });
});

describe("entity helpers", () => {
  it("users byUsername and bySponsor", async () => {
    await seedIfEmpty();
    const admin = await users.byUsername("admin");
    expect(admin?.role).toBe("admin");
    const sponsorUser = await users.byUsername("777foods");
    expect(sponsorUser?.role).toBe("sponsor");
    const sponsor = (await sponsors.all()).find((s) => s.name === "777 Foods");
    const bySponsor = await users.bySponsor(sponsor!.id);
    expect(bySponsor.length).toBe(1);
    expect(bySponsor[0].username).toBe("777foods");
  });

  it("msos byDistrict", async () => {
    await seedIfEmpty();
    const district = (await districts.all()).find((d) => d.name === "Chennai")!;
    const rows = await msos.byDistrict(district.id);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((m) => m.districtId === district.id)).toBe(true);
  });
});
