// Live smoke test against the running dev server + real AWS DynamoDB.
const BASE = "http://localhost:3000";
let cookie = "";
let pass = 0;
let fail = 0;

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = res.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0];
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    // non-JSON response
  }
  return { status: res.status, json };
}

function check(name: string, ok: boolean, extra = "") {
  if (ok) {
    pass++;
    console.log(`  ok  ${name}`);
  } else {
    fail++;
    console.log(`FAIL  ${name} ${extra}`);
  }
}

async function smoke() {
  // Health
  const health = await call("GET", "/api/health");
  check("health", health.status === 200 && (health.json as { ok: boolean }).ok === true);

  // Login (admin)
  const login = await call("POST", "/api/auth/login", { username: "admin", password: "admin123" });
  check("login admin", login.status === 200 && (login.json as { role: string }).role === "admin");

  // Me
  const me = await call("GET", "/api/auth/me");
  check("me", me.status === 200 && (me.json as { username: string }).username === "admin");

  // Options
  const options = await call("GET", "/api/options");
  const opt = options.json as { states: unknown[]; districts: unknown[]; msos: unknown[]; sponsors: unknown[]; channels: unknown[] };
  check("options", options.status === 200 && opt.states.length === 36 && opt.districts.length === 91 && opt.sponsors.length === 10 && opt.channels.length > 0);

  // Campaigns list
  const campaigns = await call("GET", "/api/campaigns?pageSize=5");
  const camp = campaigns.json as { items: { id: string; sponsorName: string; status: string }[]; total: number };
  check("campaigns list", campaigns.status === 200 && camp.total === 16 && camp.items.length === 5 && camp.items[0].sponsorName !== "");

  // Campaigns search
  const search = await call("GET", "/api/campaigns?q=777");
  check("campaigns search q=777", search.status === 200 && (search.json as { total: number }).total === 3);

  // Campaigns by status
  const running = await call("GET", "/api/campaigns?status=running");
  check("campaigns status=running", running.status === 200 && ((running.json as { items: { status: string }[] }).items.every((c) => c.status === "running")));

  // Campaign detail
  const detail = await call("GET", `/api/campaigns/${camp.items[0].id}`);
  check("campaign detail", detail.status === 200 && (detail.json as { channels: unknown[] }).channels !== undefined);

  // Dashboard
  const dash = await call("GET", "/api/dashboard");
  const dashData = dash.json as { totals: { campaigns: number; sponsors: number }; campaignsByMonth: unknown[] };
  check("dashboard", dash.status === 200 && dashData.totals.campaigns === 16 && dashData.totals.sponsors === 10 && dashData.campaignsByMonth.length === 6);

  // States list
  const states = await call("GET", "/api/states?pageSize=5");
  check("states list", states.status === 200 && (states.json as { items: { districtCount: number }[] }).items.length === 5);

  // Districts list
  const districts = await call("GET", "/api/districts?pageSize=5");
  check("districts list", districts.status === 200 && (districts.json as { items: { stateName: string }[] }).items[0].stateName !== "");

  // MSOs list
  const msos = await call("GET", "/api/msos?pageSize=5");
  check("msos list", msos.status === 200 && (msos.json as { items: { districtName: string }[] }).items[0].districtName !== "");

  // Channels list
  const channels = await call("GET", "/api/channels?pageSize=5");
  const chan = channels.json as { items: { districtNames: string[]; msoNames: string[] }[]; total: number };
  check("channels list", channels.status === 200 && chan.total > 5 && chan.items[0].districtNames !== undefined);

  // Sponsors list
  const sponsors = await call("GET", "/api/sponsors?pageSize=5");
  const spons = sponsors.json as { items: { username: string | null; campaignCount: number }[] };
  check("sponsors list", sponsors.status === 200 && spons.items[0].username !== null);

  // Reports
  const reports = await call("GET", "/api/reports?status=running");
  check("reports running", reports.status === 200 && (reports.json as { items: { status: string }[] }).items.every((c) => c.status === "running"));

  // CRUD: create a state, district, mso, channel, campaign; then delete all
  const newState = await call("POST", "/api/states", { name: "Live Test State" });
  check("state create", newState.status === 201);
  const stateId = (newState.json as { id: string }).id;

  const statePut = await call("PUT", `/api/states/${stateId}`, { name: "Live Test State 2" });
  check("state update", statePut.status === 200);

  const newDistrict = await call("POST", "/api/districts", { name: "Live Test District", stateId });
  check("district create", newDistrict.status === 201);
  const districtId = (newDistrict.json as { id: string }).id;

  const newMso = await call("POST", "/api/msos", { name: "Live Test MSO", stateId, districtId, noBox: 7 });
  check("mso create", newMso.status === 201);
  const msoId = (newMso.json as { id: string }).id;

  const newChannel = await call("POST", "/api/channels", {
    name: "Live Test Channel",
    url: "https://example.com/live.m3u8",
    operatorName: "Live Op",
    stateId,
    districtIds: [districtId],
    msoIds: [msoId],
    active: true,
  });
  check("channel create", newChannel.status === 201);
  const channelId = (newChannel.json as { id: string }).id;

  const channelGet = await call("GET", `/api/channels/${channelId}`);
  const chanDetail = channelGet.json as { districtIds: string[]; msoIds: string[] };
  check("channel detail coverage", channelGet.status === 200 && chanDetail.districtIds.includes(districtId) && chanDetail.msoIds.includes(msoId));

  const sponsor = (spons.items[0] as unknown as { id: string }) ?? null;
  const sponsorsAll = await call("GET", "/api/sponsors?pageSize=100");
  const firstSponsor = (sponsorsAll.json as { items: { id: string }[] }).items[0];
  const newCampaign = await call("POST", "/api/campaigns", {
    name: "Live Test Campaign",
    sponsorId: firstSponsor.id,
    startDate: "2026-01-01",
    endDate: "2026-12-31",
    slot: 5,
    stateIds: [stateId],
    districtIds: [districtId],
    channelIds: [channelId],
  });
  check("campaign create", newCampaign.status === 201);
  const campaignId = (newCampaign.json as { id: string }).id;

  const campaignPut = await call("PUT", `/api/campaigns/${campaignId}`, {
    name: "Live Test Campaign 2",
    sponsorId: firstSponsor.id,
    startDate: "2026-01-02",
    endDate: "2026-12-31",
    slot: 6,
    stateIds: [stateId],
    districtIds: [districtId],
    channelIds: [channelId],
  });
  check("campaign update", campaignPut.status === 200);

  // Sponsor role checks
  const sponsorLogin = await call("POST", "/api/auth/login", { username: "777foods", password: "sponsor123" });
  check("login sponsor", sponsorLogin.status === 200 && (sponsorLogin.json as { role: string }).role === "sponsor");

  const myCampaigns = await call("GET", "/api/my-campaigns");
  const mine = myCampaigns.json as { items: { sponsorId: string }[] };
  const mySponsorId = mine.items[0]?.sponsorId;
  check("my-campaigns", myCampaigns.status === 200 && mine.items.length >= 3 && mine.items.every((c) => c.sponsorId === mySponsorId));

  const forbidden = await call("GET", "/api/campaigns");
  check("sponsor blocked from admin list", forbidden.status === 403);

  // Play (sponsor, own campaign channel)
  const play = await call("GET", `/api/play?campaignId=${mine.items[0].sponsorId}&channelId=x`);
  check("play rejects unknown channel", play.status === 400 || play.status === 403 || play.status === 404);

  // Logout
  const logout = await call("POST", "/api/auth/logout");
  check("logout", logout.status === 200);

  // Admin-only after logout
  const afterLogout = await call("GET", "/api/campaigns");
  check("unauthenticated blocked", afterLogout.status === 401);

  // Cleanup (admin again)
  await call("POST", "/api/auth/login", { username: "admin", password: "admin123" });
  const delCampaign = await call("DELETE", `/api/campaigns/${campaignId}`);
  check("campaign delete", delCampaign.status === 200);
  const delChannel = await call("DELETE", `/api/channels/${channelId}`);
  check("channel delete", delChannel.status === 200);
  const delMso = await call("DELETE", `/api/msos/${msoId}`);
  check("mso delete", delMso.status === 200);
  const delDistrict = await call("DELETE", `/api/districts/${districtId}`);
  check("district delete", delDistrict.status === 200);
  const delState = await call("DELETE", `/api/states/${stateId}`);
  check("state delete", delState.status === 200);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail > 0 ? 1 : 0);
}

smoke().catch((e: unknown) => {
  console.error("smoke test crashed:", e);
  process.exit(1);
});
