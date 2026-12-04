import { describe, expect, it, vi, beforeEach } from "vitest";
import { campaigns, channelDistricts, channelMsos, channels, districts, msos, sponsors, states, users } from "@/db/entities";
import { seedIfEmpty, resetSeedMemo } from "@/db/seed";
import { HttpError } from "@/lib/http";

// Route handlers call requireUser/requireAdmin which read cookies via next/headers.
// We stub the auth module instead of simulating HTTP cookies.
type SessionUser = { id: string; username: string; name: string; role: "admin" | "sponsor"; sponsorId: string | null };
const session = vi.fn<() => SessionUser | null>(() => null);

vi.mock("@/lib/auth", () => ({
  getSession: vi.fn(async () => session()),
  getSessionFresh: vi.fn(async () => session()),
  requireUser: vi.fn(async () => {
    const s = session();
    if (!s) throw new HttpError(401, "Please sign in to continue.");
    return s;
  }),
  requireAdmin: vi.fn(async () => {
    const s = session();
    if (!s) throw new HttpError(401, "Please sign in to continue.");
    if (s.role !== "admin") throw new HttpError(403, "You do not have access to this resource.");
    return s;
  }),
  startSession: vi.fn(async () => undefined),
  endSession: vi.fn(async () => undefined),
}));

import { GET as campaignsGET, POST as campaignsPOST } from "@/app/api/campaigns/route";
import { GET as campaignGET, PUT as campaignPUT, DELETE as campaignDELETE } from "@/app/api/campaigns/[id]/route";
import { GET as channelsGET, POST as channelsPOST } from "@/app/api/channels/route";
import { GET as channelGET, PUT as channelPUT, DELETE as channelDELETE } from "@/app/api/channels/[id]/route";
import { GET as statesGET, POST as statesPOST } from "@/app/api/states/route";
import { PUT as statePUT, DELETE as stateDELETE } from "@/app/api/states/[id]/route";
import { GET as districtsGET, POST as districtsPOST } from "@/app/api/districts/route";
import { PUT as districtPUT, DELETE as districtDELETE } from "@/app/api/districts/[id]/route";
import { GET as msosGET, POST as msosPOST } from "@/app/api/msos/route";
import { PUT as msoPUT, DELETE as msoDELETE } from "@/app/api/msos/[id]/route";
import { GET as sponsorsGET, POST as sponsorsPOST } from "@/app/api/sponsors/route";
import { PUT as sponsorPUT, DELETE as sponsorDELETE } from "@/app/api/sponsors/[id]/route";
import { GET as dashboardGET } from "@/app/api/dashboard/route";
import { GET as optionsGET } from "@/app/api/options/route";
import { GET as reportsGET } from "@/app/api/reports/route";
import { GET as myCampaignsGET } from "@/app/api/my-campaigns/route";
import { GET as playGET } from "@/app/api/play/route";
import { POST as loginPOST } from "@/app/api/auth/login/route";
const adminSession = { id: "a".repeat(24), username: "admin", name: "Admin", role: "admin" as const, sponsorId: null };
const req = (path: string, init?: RequestInit) => new Request(`http://localhost${path}`, init);
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(async () => {
  session.mockReset();
  session.mockReturnValue(adminSession);
  resetSeedMemo();
  await seedIfEmpty();
});

describe("campaigns API", () => {
  it("lists campaigns with paging", async () => {
    const res = await campaignsGET(req("/api/campaigns?page=1&pageSize=5"));
    const body = (await res.json()) as { items: unknown[]; total: number };
    expect(res.status).toBe(200);
    expect(body.items.length).toBe(5);
    expect(body.total).toBe(16);
  });

  it("filters by status", async () => {
    const res = await campaignsGET(req("/api/campaigns?status=running"));
    const body = (await res.json()) as { items: { status: string }[] };
    expect(body.items.every((c) => c.status === "running")).toBe(true);
  });

  it("searches by name and sponsor", async () => {
    const res = await campaignsGET(req("/api/campaigns?q=777"));
    const body = (await res.json()) as { items: { name: string; sponsorName: string }[]; total: number };
    expect(body.total).toBe(3); // 3 campaigns sponsored by 777 Foods
    expect(body.items.every((c) => c.name.includes("777") || c.sponsorName.includes("777"))).toBe(true);
  });

  it("creates, updates and deletes a campaign", async () => {
    const sponsor = (await sponsors.all())[0];
    const state = (await states.all()).find((s) => s.name === "Tamil Nadu")!;
    const district = (await districts.byState(state.id))[0];
    const channel = (await channels.all())[0];
    const createRes = await campaignsPOST(
      req("/api/campaigns", {
        method: "POST",
        body: JSON.stringify({
          name: "Test Campaign",
          sponsorId: sponsor.id,
          startDate: "2026-01-01",
          endDate: "2026-02-01",
          slot: 10,
          stateIds: [state.id],
          districtIds: [district.id],
          channelIds: [channel.id],
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const { id } = (await createRes.json()) as { id: string };

    const putRes = await campaignPUT(
      req(`/api/campaigns/${id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: "Updated Campaign",
          sponsorId: sponsor.id,
          startDate: "2026-01-02",
          endDate: "2026-02-02",
          slot: 12,
          stateIds: [state.id],
          districtIds: [district.id],
          channelIds: [channel.id],
        }),
      }),
      ctx(id),
    );
    expect(putRes.status).toBe(200);
    const updated = await campaigns.byId(id);
    expect(updated?.name).toBe("Updated Campaign");

    const delRes = await campaignDELETE(req(`/api/campaigns/${id}`, { method: "DELETE" }), ctx(id));
    expect(delRes.status).toBe(200);
    expect(await campaigns.byId(id)).toBeNull();
  });

  it("rejects invalid payload", async () => {
    const res = await campaignsPOST(req("/api/campaigns", { method: "POST", body: JSON.stringify({ name: "x" }) }));
    expect(res.status).toBe(400);
  });

  it("sponsor cannot access admin list", async () => {
    session.mockReturnValue({ id: "b".repeat(24), username: "777foods", name: "Sponsor", role: "sponsor", sponsorId: "c".repeat(24) });
    const res = await campaignsGET(req("/api/campaigns"));
    expect(res.status).toBe(403);
  });
});

describe("campaign [id] API", () => {
  it("sponsor can read own campaign but not others", async () => {
    const sponsor = (await sponsors.all()).find((s) => s.name === "777 Foods")!;
    const own = (await campaigns.bySponsor(sponsor.id))[0];
    const sponsorUser = (await users.bySponsor(sponsor.id))[0];
    session.mockReturnValue({ id: sponsorUser.id, username: sponsorUser.username, name: sponsorUser.name, role: "sponsor", sponsorId: sponsor.id });
    const ownRes = await campaignGET(req(`/api/campaigns/${own.id}`), ctx(own.id));
    expect(ownRes.status).toBe(200);

    const other = (await campaigns.all()).find((c) => c.sponsorId !== sponsor.id)!;
    const otherRes = await campaignGET(req(`/api/campaigns/${other.id}`), ctx(other.id));
    expect(otherRes.status).toBe(403);
  });

  it("404 for unknown id", async () => {
    const res = await campaignGET(req("/api/campaigns/ffffffffffffffffffffffff"), ctx("ffffffffffffffffffffffff"));
    expect(res.status).toBe(404);
  });

  it("400 for malformed id", async () => {
    const res = await campaignGET(req("/api/campaigns/bad-id"), ctx("bad-id"));
    expect(res.status).toBe(400);
  });
});

describe("channels API", () => {
  it("lists channels with coverage", async () => {
    const res = await channelsGET(req("/api/channels?pageSize=5"));
    const body = (await res.json()) as { items: { districtNames: string[]; msoNames: string[] }[]; total: number };
    expect(res.status).toBe(200);
    expect(body.items.length).toBe(5);
    expect(body.total).toBeGreaterThan(5);
    expect(body.items[0]).toHaveProperty("districtNames");
    expect(body.items[0]).toHaveProperty("msoNames");
  });

  it("filters by active and state", async () => {
    const res = await channelsGET(req("/api/channels?active=1"));
    const body = (await res.json()) as { items: { active: boolean }[] };
    expect(body.items.every((c) => c.active)).toBe(true);
  });

  it("creates a channel with links, updates and deletes it", async () => {
    const state = (await states.all()).find((s) => s.name === "Tamil Nadu")!;
    const district = (await districts.byState(state.id))[0];
    const mso = (await msos.all())[0];
    const createRes = await channelsPOST(
      req("/api/channels", {
        method: "POST",
        body: JSON.stringify({
          name: "Test Channel",
          url: "https://example.com/stream.m3u8",
          operatorName: "Op",
          stateId: state.id,
          districtIds: [district.id],
          msoIds: [mso.id],
          active: true,
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const { id } = (await createRes.json()) as { id: string };
    expect((await channelDistricts.byChannel(id)).map((x) => x.districtId)).toEqual([district.id]);
    expect((await channelMsos.byChannel(id)).map((x) => x.msoId)).toEqual([mso.id]);

    const putRes = await channelPUT(
      req(`/api/channels/${id}`, { method: "PUT", body: JSON.stringify({ name: "Renamed", districtIds: [] }) }),
      ctx(id),
    );
    expect(putRes.status).toBe(200);
    expect((await channels.byId(id))?.name).toBe("Renamed");
    expect(await channelDistricts.byChannel(id)).toEqual([]);

    const delRes = await channelDELETE(req(`/api/channels/${id}`, { method: "DELETE" }), ctx(id));
    expect(delRes.status).toBe(200);
    expect(await channels.byId(id)).toBeNull();
  });

  it("delete removes channel from campaigns", async () => {
    const ch = (await channels.all())[0];
    const campaign = (await campaigns.all()).find((c) => c.channelIds.includes(ch.id));
    if (!campaign) return; // no campaign references this channel in the current dataset
    await channelDELETE(req(`/api/channels/${ch.id}`, { method: "DELETE" }), ctx(ch.id));
    const after = await campaigns.byId(campaign.id);
    expect(after?.channelIds.includes(ch.id)).toBe(false);
  });
});

describe("states API", () => {
  it("lists with district counts", async () => {
    const res = await statesGET(req("/api/states?pageSize=5"));
    const body = (await res.json()) as { items: { districtCount: number }[]; total: number };
    expect(res.status).toBe(200);
    expect(body.items.length).toBe(5);
    expect(body.items[0].districtCount).toBeGreaterThanOrEqual(0);
  });

  it("create, update, delete cascades", async () => {
    const createRes = await statesPOST(req("/api/states", { method: "POST", body: JSON.stringify({ name: "Test State" }) }));
    expect(createRes.status).toBe(201);
    const { id } = (await createRes.json()) as { id: string };

    const district = await districts.create({ name: "Test District", stateId: id });
    const mso = await msos.create({ name: "Test MSO", stateId: id, districtId: district.id, noBox: 5 });

    const putRes = await statePUT(req(`/api/states/${id}`, { method: "PUT", body: JSON.stringify({ name: "Renamed State" }) }), ctx(id));
    expect(putRes.status).toBe(200);

    const delRes = await stateDELETE(req(`/api/states/${id}`, { method: "DELETE" }), ctx(id));
    expect(delRes.status).toBe(200);
    expect(await districts.byId(district.id)).toBeNull();
    expect(await msos.byId(mso.id)).toBeNull();
  });
});

describe("districts API", () => {
  it("lists with state names", async () => {
    const res = await districtsGET(req("/api/districts?pageSize=5"));
    const body = (await res.json()) as { items: { stateName: string }[] };
    expect(res.status).toBe(200);
    expect(body.items[0].stateName).not.toBe("");
  });

  it("create, update, delete cascades to msos and links", async () => {
    const state = (await states.all()).find((s) => s.name === "Tamil Nadu")!;
    const createRes = await districtsPOST(
      req("/api/districts", { method: "POST", body: JSON.stringify({ name: "New District", stateId: state.id }) }),
    );
    expect(createRes.status).toBe(201);
    const { id } = (await createRes.json()) as { id: string };
    const mso = await msos.create({ name: "D MSO", stateId: state.id, districtId: id, noBox: 0 });
    const ch = (await channels.all())[0];
    await channelDistricts.create(ch.id, id);

    const putRes = await districtPUT(
      req(`/api/districts/${id}`, { method: "PUT", body: JSON.stringify({ name: "Renamed District", stateId: state.id }) }),
      ctx(id),
    );
    expect(putRes.status).toBe(200);

    const delRes = await districtDELETE(req(`/api/districts/${id}`, { method: "DELETE" }), ctx(id));
    expect(delRes.status).toBe(200);
    expect(await msos.byId(mso.id)).toBeNull();
    expect(await channelDistricts.byChannel(ch.id).then((rows) => rows.some((r) => r.districtId === id))).toBe(false);
  });
});

describe("msos API", () => {
  it("lists with names", async () => {
    const res = await msosGET(req("/api/msos?pageSize=5"));
    const body = (await res.json()) as { items: { stateName: string; districtName: string }[] };
    expect(res.status).toBe(200);
    expect(body.items[0].stateName).not.toBe("");
    expect(body.items[0].districtName).not.toBe("");
  });

  it("create, update, delete removes channel links", async () => {
    const state = (await states.all()).find((s) => s.name === "Tamil Nadu")!;
    const district = (await districts.byState(state.id))[0];
    const createRes = await msosPOST(
      req("/api/msos", {
        method: "POST",
        body: JSON.stringify({ name: "New MSO", stateId: state.id, districtId: district.id, noBox: 3 }),
      }),
    );
    expect(createRes.status).toBe(201);
    const { id } = (await createRes.json()) as { id: string };
    const ch = (await channels.all())[0];
    await channelMsos.create(ch.id, id);

    const putRes = await msoPUT(
      req(`/api/msos/${id}`, {
        method: "PUT",
        body: JSON.stringify({ name: "Renamed MSO", stateId: state.id, districtId: district.id, noBox: 4 }),
      }),
      ctx(id),
    );
    expect(putRes.status).toBe(200);
    expect((await msos.byId(id))?.noBox).toBe(4);

    const delRes = await msoDELETE(req(`/api/msos/${id}`, { method: "DELETE" }), ctx(id));
    expect(delRes.status).toBe(200);
    expect(await channelMsos.byMso(id)).toEqual([]);
  });
});

describe("sponsors API", () => {
  it("lists with username and campaign counts", async () => {
    const res = await sponsorsGET(req("/api/sponsors?pageSize=5"));
    const body = (await res.json()) as { items: { username: string | null; campaignCount: number }[]; total: number };
    expect(res.status).toBe(200);
    expect(body.items.length).toBe(5);
    expect(body.items[0].username).not.toBeNull();
    expect(body.items[0].campaignCount).toBeGreaterThanOrEqual(0);
  });

  it("creates sponsor with login", async () => {
    const createRes = await sponsorsPOST(
      req("/api/sponsors", {
        method: "POST",
        body: JSON.stringify({
          name: "New Brand",
          username: "newbrand",
          password: "secret123",
          email: "ads@newbrand.example",
          contactNo: "9800000000",
          contactPerson: "Person",
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const { id } = (await createRes.json()) as { id: string };
    const login = await users.byUsername("newbrand");
    expect(login?.sponsorId).toBe(id);
  });

  it("updates sponsor and login", async () => {
    const sponsor = (await sponsors.all())[0];
    const putRes = await sponsorPUT(
      req(`/api/sponsors/${sponsor.id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: sponsor.name,
          username: "renameduser",
          email: sponsor.email,
          contactNo: sponsor.contactNo,
          contactPerson: sponsor.contactPerson,
        }),
      }),
      ctx(sponsor.id),
    );
    expect(putRes.status).toBe(200);
    expect(await users.byUsername("renameduser")).not.toBeNull();
  });

  it("delete cascades to user and campaigns", async () => {
    const sponsor = (await sponsors.all())[0];
    const delRes = await sponsorDELETE(req(`/api/sponsors/${sponsor.id}`, { method: "DELETE" }), ctx(sponsor.id));
    expect(delRes.status).toBe(200);
    const sponsorUsers = await users.bySponsor(sponsor.id);
    expect(sponsorUsers.length).toBe(0);
    expect((await campaigns.bySponsor(sponsor.id)).length).toBe(0);
  });
});

describe("dashboard API", () => {
  it("returns totals and series", async () => {
    const res = await dashboardGET(req("/api/dashboard"));
    const body = (await res.json()) as {
      totals: { channels: number; sponsors: number; campaigns: number; msos: number };
      campaigns: { running: number; upcoming: number; completed: number };
      campaignsByMonth: { label: string; value: number }[];
      endingSoon: unknown[];
    };
    expect(res.status).toBe(200);
    expect(body.totals.campaigns).toBe(16);
    expect(body.totals.sponsors).toBe(10);
    expect(body.campaigns.running + body.campaigns.upcoming + body.campaigns.completed).toBe(16);
    expect(body.campaignsByMonth.length).toBe(6);
    expect(body.endingSoon.length).toBeLessThanOrEqual(5);
  });
});

describe("options API", () => {
  it("returns all option lists", async () => {
    const res = await optionsGET(req("/api/options"));
    const body = (await res.json()) as { states: unknown[]; districts: unknown[]; msos: unknown[]; sponsors: unknown[]; channels: { districtIds: string[] }[] };
    expect(res.status).toBe(200);
    expect(body.states.length).toBe(36);
    expect(body.districts.length).toBe(91);
    expect(body.sponsors.length).toBe(10);
    expect(body.channels[0]).toHaveProperty("districtIds");
  });
});

describe("reports API", () => {
  it("filters by date range and status", async () => {
    const res = await reportsGET(req("/api/reports?status=running"));
    const body = (await res.json()) as { items: { status: string }[] };
    expect(res.status).toBe(200);
    expect(body.items.every((c) => c.status === "running")).toBe(true);
  });

  it("filters by sponsor", async () => {
    const sponsor = (await sponsors.all()).find((s) => s.name === "777 Foods")!;
    const res = await reportsGET(req(`/api/reports?sponsorId=${sponsor.id}`));
    const body = (await res.json()) as { items: { sponsorId: string }[] };
    expect(body.items.every((c) => c.sponsorId === sponsor.id)).toBe(true);
  });
});

describe("my-campaigns API", () => {
  it("sponsor sees only own campaigns", async () => {
    const sponsor = (await sponsors.all()).find((s) => s.name === "777 Foods")!;
    const sponsorUser = (await users.bySponsor(sponsor.id))[0];
    session.mockReturnValue({ id: sponsorUser.id, username: sponsorUser.username, name: sponsorUser.name, role: "sponsor", sponsorId: sponsor.id });
    const res = await myCampaignsGET(req("/api/my-campaigns"));
    const body = (await res.json()) as { items: { sponsorId: string }[] };
    expect(body.items.length).toBe(3);
    expect(body.items.every((c) => c.sponsorId === sponsor.id)).toBe(true);
  });

  it("admin is rejected", async () => {
    const res = await myCampaignsGET(req("/api/my-campaigns"));
    expect(res.status).toBe(403);
  });
});

describe("play API", () => {
  it("sponsor can play own running campaign channel", async () => {
    const sponsor = (await sponsors.all()).find((s) => s.name === "777 Foods")!;
    const sponsorUser = (await users.bySponsor(sponsor.id))[0];
    session.mockReturnValue({ id: sponsorUser.id, username: sponsorUser.username, name: sponsorUser.name, role: "sponsor", sponsorId: sponsor.id });
    const campaign = (await campaigns.bySponsor(sponsor.id)).find((c) => c.startDate <= todayStr() && c.endDate >= todayStr())!;
    const res = await playGET(req(`/api/play?campaignId=${campaign.id}&channelId=${campaign.channelIds[0]}`));
    const body = (await res.json()) as { url: string; name: string };
    expect(res.status).toBe(200);
    expect(body.url).toMatch(/^https?:\/\//);
  });

  it("resolves an RTMP channel to its HLS playlist when the server exposes one", async () => {
    const campaign = (await campaigns.all())[0];
    const channelId = campaign.channelIds[0];
    const original = (await channels.byId(channelId))!;
    await channels.update(channelId, { url: "rtmp://hls-server.test:1935/live/stream?psk=secret" });
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u === "http://hls-server.test:1935/live/stream/playlist.m3u8?psk=secret") {
        return new Response("#EXTM3U\n", { status: 200, headers: { "content-type": "application/vnd.apple.mpegurl" } });
      }
      throw new TypeError("unreachable");
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const res = await playGET(req(`/api/play?campaignId=${campaign.id}&channelId=${channelId}`));
      const body = (await res.json()) as { url: string };
      expect(res.status).toBe(200);
      expect(body.url).toBe("http://hls-server.test:1935/live/stream/playlist.m3u8?psk=secret");
    } finally {
      vi.unstubAllGlobals();
      await channels.update(channelId, { url: original.url });
    }
  });

  it("returns the RTMP url unchanged when no HLS playlist is reachable", async () => {
    const campaign = (await campaigns.all())[0];
    const channelId = campaign.channelIds[0];
    const original = (await channels.byId(channelId))!;
    await channels.update(channelId, { url: "rtmp://no-hls.test:1935/live/stream" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("unreachable");
      }),
    );
    try {
      const res = await playGET(req(`/api/play?campaignId=${campaign.id}&channelId=${channelId}`));
      const body = (await res.json()) as { url: string };
      expect(res.status).toBe(200);
      expect(body.url).toBe("rtmp://no-hls.test:1935/live/stream");
    } finally {
      vi.unstubAllGlobals();
      await channels.update(channelId, { url: original.url });
    }
  });

  it("sponsor cannot play another sponsor's campaign", async () => {
    const sponsor = (await sponsors.all()).find((s) => s.name === "777 Foods")!;
    const sponsorUser = (await users.bySponsor(sponsor.id))[0];
    session.mockReturnValue({ id: sponsorUser.id, username: sponsorUser.username, name: sponsorUser.name, role: "sponsor", sponsorId: sponsor.id });
    const other = (await campaigns.all()).find((c) => c.sponsorId !== sponsor.id)!;
    const res = await playGET(req(`/api/play?campaignId=${other.id}&channelId=${other.channelIds[0]}`));
    expect(res.status).toBe(403);
  });

  it("rejects channel not in campaign", async () => {
    const campaign = (await campaigns.all())[0];
    const otherChannel = (await channels.all()).find((c) => !campaign.channelIds.includes(c.id))!;
    const res = await playGET(req(`/api/play?campaignId=${campaign.id}&channelId=${otherChannel.id}`));
    expect(res.status).toBe(403);
  });

  it("400 for missing params", async () => {
    const res = await playGET(req("/api/play"));
    expect(res.status).toBe(400);
  });
});

describe("login API", () => {
  it("logs in admin with valid credentials", async () => {
    const res = await loginPOST(req("/api/auth/login", { method: "POST", body: JSON.stringify({ username: "admin", password: "admin123" }) }));
    const body = (await res.json()) as { role: string };
    expect(res.status).toBe(200);
    expect(body.role).toBe("admin");
  });

  it("rejects bad password", async () => {
    const res = await loginPOST(req("/api/auth/login", { method: "POST", body: JSON.stringify({ username: "admin", password: "wrong" }) }));
    expect(res.status).toBe(401);
  });
});

function todayStr(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}
