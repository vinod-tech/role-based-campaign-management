import * as entities from "./entities";
import { newId } from "./entities";
import { ensureTable, store } from "./index";
import type { Campaign, Channel, District, Mso, Sponsor, State, User } from "./schema";
import { hashPassword } from "../lib/password";
import { addDays, todayStr } from "../lib/date";

const STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana",
  "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur",
  "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana",
  "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal", "Andaman and Nicobar Islands", "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
];

const DISTRICTS: Record<string, string[]> = {
  "Andhra Pradesh": ["Anantapur", "Chittoor", "East Godavari", "Guntur", "Krishna", "Kurnool", "Nellore", "Prakasam", "Srikakulam", "Visakhapatnam", "Vizianagaram", "West Godavari", "YSR Kadapa"],
  "Tamil Nadu": ["Ariyalur", "Chengalpattu", "Chennai", "Coimbatore", "Cuddalore", "Dharmapuri", "Dindigul", "Erode", "Kallakurichi", "Kancheepuram", "Kanyakumari", "Karur", "Krishnagiri", "Madurai", "Mayiladuthurai", "Nagapattinam", "Namakkal", "Nilgiris", "Perambalur", "Pudukkottai", "Ramanathapuram", "Ranipet", "Salem", "Sivagangai", "Tenkasi", "Thanjavur", "Theni", "Thoothukudi", "Tiruchirappalli", "Tirunelveli", "Tirupathur", "Tiruppur", "Tiruvallur", "Tiruvannamalai", "Tiruvarur", "Vellore", "Viluppuram", "Virudhunagar"],
  Puducherry: ["Pondicherry", "Karaikal", "Mahe", "Yanam"],
  Kerala: ["Alappuzha", "Ernakulam", "Idukki", "Kannur", "Kasaragod", "Kollam", "Kottayam", "Kozhikode", "Malappuram", "Palakkad", "Pathanamthitta", "Thiruvananthapuram", "Thrissur", "Wayanad"],
  Karnataka: ["Bengaluru Urban", "Mysuru", "Mangaluru", "Hubballi-Dharwad", "Belagavi", "Ballari", "Shivamogga", "Tumakuru"],
  Telangana: ["Hyderabad", "Rangareddy", "Warangal", "Karimnagar", "Nizamabad", "Khammam"],
  Maharashtra: ["Mumbai", "Pune", "Nagpur", "Nashik", "Thane"],
  Delhi: ["New Delhi", "North Delhi", "South Delhi"],
};

const BRANDS = [
  "7 Star TV", "Amma TV", "SS Varma", "Vasantham Local", "Namma Cable", "Kovai Vision", "Pasumai Channel",
  "Sun City Net", "Thendral Local", "Metro Vision", "Star Cable Net", "Ocean TV", "Rainbow Vision", "Lotus Media",
  "Sri Murugan TV", "Galaxy Network", "Hi-Tech Vision", "Pearl Digital", "Raja Local TV", "Valluvar TV",
  "Kaveri Vision", "Aadhavan TV", "Tamizh Local", "Sakthi Cable",
];
const OPERATORS = ["Ramesh", "Senthil Kumar", "Murugan", "Karthik", "Balaji", "Prakash", "Anand", "Suresh", "Dinesh", "Manikandan", "Gopal", "Arun"];

const STREAMS = [
  "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8",
  "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
  "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4",
  "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4",
];

const SPONSORS = [
  { name: "777 Foods", username: "777foods", email: "marketing@777foods.in", contactNo: "9840012345", contactPerson: "Rajesh Kumar" },
  { name: "The Chennai Mobiles", username: "tcm", email: "ads@chennaimobiles.com", contactNo: "9514155000", contactPerson: "Saddam" },
  { name: "Star Vijay", username: "starvijay", email: "promo@starvijay.example", contactNo: "9840234567", contactPerson: "Meena Sundaram" },
  { name: "Pathway Productions", username: "pathway", email: "hello@pathwayprod.example", contactNo: "9840094129", contactPerson: "Arun" },
  { name: "Vummidi Bangaru Jewellers", username: "vbj2026", email: "campaigns@vbj.example", contactNo: "9790045701", contactPerson: "Caleb" },
  { name: "iHorse Pictures", username: "ihp", email: "media@ihorsepictures.example", contactNo: "9840938232", contactPerson: "Vinod Thanigai Arasu" },
  { name: "Aachi Masala", username: "aachi", email: "brand@aachi.example", contactNo: "9444123456", contactPerson: "Lakshmi Narayanan" },
  { name: "Saravana Stores", username: "saravana", email: "ads@saravanastores.example", contactNo: "9444765432", contactPerson: "Ganesh Babu" },
  { name: "Pothys Silks", username: "pothys", email: "marketing@pothys.example", contactNo: "9382012345", contactPerson: "Revathi" },
  { name: "Nalli Silks", username: "nalli", email: "ads@nalli.example", contactNo: "9444333222", contactPerson: "Padmini" },
];

type CampaignSeed = {
  name: string;
  sponsor: string;
  start: number;
  end: number;
  slot: number;
  states: string[];
  districts: string[];
};

const CAMPAIGNS: CampaignSeed[] = [
  { name: "777 Gingelly Oil – 30s", sponsor: "777 Foods", start: -12, end: 18, slot: 20, states: ["Tamil Nadu"], districts: ["Chennai", "Coimbatore", "Madurai", "Salem"] },
  { name: "Digital Hub – Smartphone Kaalam", sponsor: "The Chennai Mobiles", start: -5, end: 25, slot: 20, states: ["Tamil Nadu"], districts: ["Chennai", "Tiruchirappalli", "Vellore"] },
  { name: "Illatharigalin Neram", sponsor: "Star Vijay", start: -20, end: 10, slot: 15, states: ["Tamil Nadu", "Puducherry"], districts: ["Madurai", "Tirunelveli", "Pondicherry", "Karaikal"] },
  { name: "Carmeni Selvam", sponsor: "Pathway Productions", start: 7, end: 67, slot: 20, states: ["Tamil Nadu"], districts: ["Chennai", "Kancheepuram", "Tiruvallur"] },
  { name: "Akshaya Tritiya Gold Rush", sponsor: "Vummidi Bangaru Jewellers", start: -45, end: -15, slot: 25, states: ["Tamil Nadu"], districts: ["Chennai", "Chengalpattu", "Kancheepuram"] },
  { name: "Aachi Masala – Summer Taste", sponsor: "Aachi Masala", start: -70, end: -40, slot: 20, states: ["Tamil Nadu"], districts: ["Coimbatore", "Erode", "Tiruppur"] },
  { name: "Aachi Masala – Monsoon Recipes", sponsor: "Aachi Masala", start: -3, end: 27, slot: 20, states: ["Tamil Nadu", "Puducherry"], districts: ["Chennai", "Pondicherry", "Cuddalore"] },
  { name: "Pongal Special Offers", sponsor: "Saravana Stores", start: -130, end: -100, slot: 30, states: ["Tamil Nadu"], districts: ["Chennai", "Madurai", "Thanjavur"] },
  { name: "Saravana Stores – Festive Rush", sponsor: "Saravana Stores", start: -1, end: 29, slot: 30, states: ["Tamil Nadu"], districts: ["Chennai", "Tiruvallur", "Vellore", "Ranipet"] },
  { name: "Diwali Silk Festival", sponsor: "Pothys Silks", start: -210, end: -180, slot: 20, states: ["Tamil Nadu"], districts: ["Chennai", "Coimbatore", "Salem"] },
  { name: "Wedding Season Sarees", sponsor: "Pothys Silks", start: 14, end: 44, slot: 20, states: ["Tamil Nadu"], districts: ["Madurai", "Tiruchirappalli", "Thanjavur"] },
  { name: "Onam Bonanza", sponsor: "Nalli Silks", start: -2, end: 12, slot: 18, states: ["Kerala"], districts: ["Ernakulam", "Thrissur", "Kozhikode", "Thiruvananthapuram"] },
  { name: "iHorse Pictures – Film Promo", sponsor: "iHorse Pictures", start: 2, end: 30, slot: 20, states: ["Tamil Nadu", "Andhra Pradesh"], districts: ["Chennai", "Guntur", "Krishna"] },
  { name: "777 Sunflower Oil Launch", sponsor: "777 Foods", start: 15, end: 45, slot: 20, states: ["Tamil Nadu", "Kerala"], districts: ["Chennai", "Kannur", "Kollam"] },
  { name: "777 Gingelly Oil Festival", sponsor: "777 Foods", start: -95, end: -65, slot: 20, states: ["Tamil Nadu"], districts: ["Salem", "Namakkal", "Dindigul"] },
  { name: "Mega Mobile Sale", sponsor: "The Chennai Mobiles", start: -40, end: -10, slot: 20, states: ["Tamil Nadu"], districts: ["Chennai", "Chengalpattu"] },
];

let seeding: Promise<void> | null = null;

export function seedIfEmpty(): Promise<void> {
  if (!seeding) {
    seeding = runSeed().catch((e) => {
      seeding = null;
      throw e;
    });
  }
  return seeding;
}

/** Test hook: forget the memoized seed run so a cleared table can be re-seeded. */
export function resetSeedMemo(): void {
  seeding = null;
}

async function runSeed() {
  await ensureTable();
  // Cross-process guard: only the first caller to claim the lock seeds.
  const claimed = await entities.seedLocks.claim();
  if (!claimed) return; // someone else is seeding (or has seeded)
  try {
    if ((await entities.users.all()).length > 0) return;

    let seed = 12345;
    const rand = (min: number, max: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return min + (seed % (max - min + 1));
    };
    const day = 86400000;

    // States & districts
    const stateDocs: State[] = STATES.map((name) => ({ id: newId(), name }));
    await store.batchPut(stateDocs.map((s) => ({ ...s, pk: "state", sk: s.id })));
    const stateId = new Map(stateDocs.map((s) => [s.name, s.id]));
    const districtDocs: District[] = Object.entries(DISTRICTS).flatMap(([st, list]) =>
      list.map((name) => ({ id: newId(), name, stateId: stateId.get(st)! })),
    );
    await store.batchPut(districtDocs.map((d) => ({ ...d, pk: "district", sk: d.id })));
    const districtId = new Map(districtDocs.map((d) => [`${d.stateId}|${d.name}`, d.id]));
    const did = (st: string, name: string) => districtId.get(`${stateId.get(st)!}|${name}`)!;

    // MSOs
    const msoDocs: Mso[] = [];
    const msoGroups: Record<string, string[]> = {
      "Tamil Nadu": ["SCV", "GDN"],
      Puducherry: ["TCCL", "SCV"],
      Kerala: ["Kerala Vision"],
      "Andhra Pradesh": ["APSFL"],
    };
    for (const [st, mlist] of Object.entries(msoGroups)) {
      DISTRICTS[st].forEach((d, i) => {
        mlist.forEach((m, j) => {
          if (j === 1 && i % 3 !== 0) return;
          msoDocs.push({ id: newId(), name: m, stateId: stateId.get(st)!, districtId: did(st, d), noBox: m === "TCCL" ? 0 : rand(20000, 99000) });
        });
      });
    }
    await store.batchPut(msoDocs.map((m) => ({ ...m, pk: "mso", sk: m.id })));
    const msosByDistrict = new Map<string, string[]>();
    for (const m of msoDocs) msosByDistrict.set(m.districtId, [...(msosByDistrict.get(m.districtId) ?? []), m.id]);

    // Channels
    const channelDocs: Channel[] = [];
    const channelMeta: { primary: string; secondary?: string }[] = [];
    let counter = 0;
    for (const st of ["Tamil Nadu", "Puducherry", "Kerala", "Andhra Pradesh"]) {
      const list = DISTRICTS[st];
      list.forEach((d, i) => {
        for (let k = 0; k < 3; k++) {
          const brand = BRANDS[(i * 3 + k) % BRANDS.length];
          const op = OPERATORS[(counter + k) % OPERATORS.length];
          counter++;
          channelDocs.push({
            id: newId(),
            name: brand,
            url: STREAMS[counter % STREAMS.length],
            operatorName: op,
            operatorContact: `98${rand(10000000, 99999999)}`,
            operatorEmail: counter % 3 === 0 ? `${op.toLowerCase().replace(/\s+/g, ".")}@${brand.toLowerCase().replace(/[^a-z0-9]+/g, "")}.in` : null,
            stateId: stateId.get(st)!,
            active: counter % 11 !== 0,
            createdAt: new Date(Date.now() - rand(0, 175) * day).toISOString(),
          });
          channelMeta.push({
            primary: did(st, d),
            secondary: counter % 5 === 0 ? did(st, list[(i + 1) % list.length]) : undefined,
          });
        }
      });
    }
    await store.batchPut(channelDocs.map((c) => ({ ...c, pk: "channel", sk: c.id })));
    const cdDocs: { channelId: string; districtId: string }[] = [];
    const cmDocs: { channelId: string; msoId: string }[] = [];
    const channelsByDistrict = new Map<string, string[]>();
    channelDocs.forEach((c, i) => {
      const meta = channelMeta[i];
      for (const d of [meta.primary, meta.secondary]) {
        if (d === undefined) continue;
        cdDocs.push({ channelId: c.id, districtId: d });
        channelsByDistrict.set(d, [...(channelsByDistrict.get(d) ?? []), c.id]);
      }
      for (const m of msosByDistrict.get(meta.primary) ?? []) cmDocs.push({ channelId: c.id, msoId: m });
    });
    await store.batchPut(cdDocs.map((x) => ({ pk: `chdist#${x.channelId}`, sk: x.districtId, ...x })));
    await store.batchPut(cmDocs.map((x) => ({ pk: `chmso#${x.channelId}`, sk: x.msoId, ...x })));

    // Admin + sponsors
    const admin: User = { id: newId(), username: "admin", passwordHash: hashPassword("admin123"), name: "Vinod T", role: "admin", sponsorId: null };
    await entities.users.createLogin(admin);
    const sponsorDocs: Sponsor[] = SPONSORS.map(
      (s, i): Sponsor => ({
        id: newId(),
        name: s.name,
        email: s.email,
        contactNo: s.contactNo,
        contactPerson: s.contactPerson,
        createdAt: new Date(Date.now() - (i * 17 + 3) * day).toISOString(),
      }),
    );
    await store.batchPut(sponsorDocs.map((s) => ({ ...s, pk: "sponsor", sk: s.id })));
    const sponsorId = new Map(sponsorDocs.map((s) => [s.name, s.id]));
    const sponsorHash = hashPassword("sponsor123");
    await store.batchPut(
      SPONSORS.map(
        (s): Record<string, unknown> => {
          const u: User = {
            id: newId(),
            username: s.username,
            passwordHash: sponsorHash,
            name: s.contactPerson,
            role: "sponsor",
            sponsorId: sponsorId.get(s.name)!,
          };
          return { ...u, pk: "user", sk: `name#${u.username}`, gsi1pk: "user#username", gsi1sk: u.username };
        },
      ),
    );

    // Campaigns (dates are relative to today so statuses look alive)
    const today = todayStr();
    const campaignDocs: Campaign[] = CAMPAIGNS.map((c) => {
      const dIds = c.districts.map((d) => {
        const st = c.states.find((s) => DISTRICTS[s]?.includes(d));
        return did(st!, d);
      });
      const chIds = [...new Set(dIds.flatMap((d) => (channelsByDistrict.get(d) ?? []).slice(0, 4)))];
      return {
        id: newId(),
        name: c.name,
        sponsorId: sponsorId.get(c.sponsor)!,
        startDate: addDays(today, c.start),
        endDate: addDays(today, c.end),
        slot: c.slot,
        stateIds: c.states.map((s) => stateId.get(s)!),
        districtIds: dIds,
        channelIds: chIds,
        createdAt: new Date().toISOString(),
      };
    });
    await store.batchPut(campaignDocs.map((c) => ({ ...c, pk: "campaign", sk: c.id })));
  } catch (e) {
    // Release the lock so a transient failure can be retried on the next boot.
    await entities.seedLocks.release().catch(() => undefined);
    throw e;
  }
}
