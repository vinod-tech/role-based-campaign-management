import { describe, expect, it, beforeEach } from "vitest";
import { campaigns, channelDistricts, channels, districts, sponsors, states } from "@/db/entities";
import { seedIfEmpty, resetSeedMemo } from "@/db/seed";
import { loadCampaignDetails } from "@/lib/campaigns";
import { listChannels } from "@/lib/channels";

beforeEach(() => {
  resetSeedMemo();
});

describe("loadCampaignDetails", () => {
  it("resolves names for seeded campaigns", async () => {
    await seedIfEmpty();
    const details = await loadCampaignDetails();
    expect(details.length).toBe(16);
    const first = details[0];
    expect(first.sponsorName).not.toBe("");
    expect(first.states.length).toBeGreaterThan(0);
    expect(first.districts.length).toBeGreaterThan(0);
    expect(first.channels.length).toBeGreaterThan(0);
    expect(["upcoming", "running", "completed"]).toContain(first.status);
    for (const ch of first.channels) {
      expect(ch.name).not.toBe("");
      expect(Array.isArray(ch.districts)).toBe(true);
    }
  });

  it("filters by sponsor and by id", async () => {
    await seedIfEmpty();
    const sponsor = (await sponsors.all()).find((s) => s.name === "777 Foods")!;
    const own = await loadCampaignDetails({ where: { sponsorId: sponsor.id } });
    expect(own.length).toBe(3);
    expect(own.every((c) => c.sponsorId === sponsor.id)).toBe(true);

    const one = await loadCampaignDetails({ where: { id: own[0].id } });
    expect(one.length).toBe(1);
    expect(one[0].id).toBe(own[0].id);
  });

  it("supports limit/skip paging", async () => {
    await seedIfEmpty();
    const page1 = await loadCampaignDetails({ limit: 5, skip: 0 });
    const page2 = await loadCampaignDetails({ limit: 5, skip: 5 });
    expect(page1.length).toBe(5);
    expect(page2.length).toBe(5);
    expect(page1[0].id).not.toBe(page2[0].id);
  });

  it("returns [] for unknown id", async () => {
    await seedIfEmpty();
    expect(await loadCampaignDetails({ where: { id: "ffffffffffffffffffffffff" } })).toEqual([]);
  });
});

describe("listChannels", () => {
  it("resolves district and MSO coverage", async () => {
    await seedIfEmpty();
    const rows = await listChannels();
    expect(rows.length).toBeGreaterThan(0);
    const withDistricts = rows.find((r) => r.districtIds.length > 0)!;
    expect(withDistricts.districtNames.length).toBe(withDistricts.districtIds.length);
    expect(withDistricts.districtNames.every((n) => n.length > 0)).toBe(true);
    expect(withDistricts.stateName).not.toBeNull();
  });

  it("filters by id, state and active", async () => {
    await seedIfEmpty();
    const all = await listChannels();
    const one = await listChannels({ id: all[0].id });
    expect(one.length).toBe(1);
    expect(one[0].id).toBe(all[0].id);

    const activeRows = await listChannels({ active: true });
    expect(activeRows.every((r) => r.active)).toBe(true);
    const inactiveRows = await listChannels({ active: false });
    expect(inactiveRows.every((r) => !r.active)).toBe(true);
    expect(activeRows.length + inactiveRows.length).toBe(all.length);

    const stateRows = await listChannels({ stateId: all[0].stateId! });
    expect(stateRows.every((r) => r.stateId === all[0].stateId)).toBe(true);
  });

  it("paging with limit/skip", async () => {
    await seedIfEmpty();
    const p1 = await listChannels({}, 3, 0);
    const p2 = await listChannels({}, 3, 3);
    expect(p1.length).toBe(3);
    expect(p2.length).toBe(3);
    const ids1 = new Set(p1.map((r) => r.id));
    expect(p2.every((r) => !ids1.has(r.id))).toBe(true);
  });
});

describe("coverage integrity", () => {
  it("channel districts match link rows", async () => {
    await seedIfEmpty();
    const ch = (await channels.all())[0];
    const links = await channelDistricts.byChannel(ch.id);
    const [row] = await listChannels({ id: ch.id });
    expect(new Set(row.districtIds)).toEqual(new Set(links.map((l) => l.districtId)));
  });

  it("districts resolve to their state", async () => {
    await seedIfEmpty();
    const st = (await states.all())[0];
    const rows = await districts.byState(st.id);
    expect(rows.every((d) => d.stateId === st.id)).toBe(true);
  });

  it("campaigns bySponsor only returns own campaigns", async () => {
    await seedIfEmpty();
    const sponsor = (await sponsors.all())[0];
    const rows = await campaigns.bySponsor(sponsor.id);
    expect(rows.every((c) => c.sponsorId === sponsor.id)).toBe(true);
  });
});
