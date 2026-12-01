import { randomUUID } from "node:crypto";
import { store, type Key } from "./index";
import type {
  Campaign,
  Channel,
  ChannelDistrict,
  ChannelMso,
  District,
  Mso,
  Sponsor,
  State,
  User,
} from "./schema";

/** 24-char hex id, same shape as a Mongo ObjectId so existing UI links keep working. */
export function newId(): string {
  const bytes = randomUUID().replace(/-/g, "");
  return bytes.slice(0, 24);
}

export const isValidId = (id: string): boolean => /^[0-9a-f]{24}$/.test(id);

const nowIso = () => new Date().toISOString();

// ---------- Users ----------
export const users = {
  byUsername: (username: string) => store.get<User>("user", `name#${username}`),
  /** Looks up by id. Seeded users only have a name# login row, so fall back
   * to a type scan when the id# row is absent. */
  byId: async (id: string) => {
    const byId = await store.get<User>("user", `id#${id}`);
    if (byId) return byId;
    const all = await store.byType<User>("user");
    return all.find((x) => x.id === id) ?? null;
  },
  bySponsor: (sponsorId: string) => store.byType<User>("user", { filter: "sponsorId = :s", values: { ":s": sponsorId } }),
  all: () => store.byType<User>("user"),
  create: (u: Omit<User, "id"> & { id?: string }) => {
    const id = u.id ?? newId();
    return store.put<User>({ ...u, id, pk: "user", sk: `id#${id}` });
  },
  createLogin: (u: User) => store.putRaw({ ...u, pk: "user", sk: `name#${u.username}`, gsi1pk: "user#username", gsi1sk: u.username }),
  removeLogin: (username: string) => store.delete("user", `name#${username}`),
  /** Updates the login row (sk = name#username) for a user id. A username
   * change rewrites the row because the sk embeds the username. */
  update: async (id: string, set: Partial<User>) => {
    const byId = await store.get<User>("user", `id#${id}`);
    const current = byId ?? (await store.byType<User>("user")).find((x) => x.id === id);
    if (!current) return;
    const newUsername = set.username ?? current.username;
    const next = { ...current, ...set, username: newUsername };
    if (newUsername !== current.username) {
      await store.delete("user", `name#${current.username}`);
      await store.putRaw({ ...next, pk: "user", sk: `name#${newUsername}`, gsi1pk: "user#username", gsi1sk: newUsername });
    } else {
      await store.update("user", `name#${current.username}`, set);
    }
  },
  /** Deletes both the id# row (if any) and the name# login row for a user id. */
  delete: async (id: string) => {
    const byId = await store.get<User>("user", `id#${id}`);
    if (byId) {
      await store.delete("user", `id#${id}`);
      await store.delete("user", `name#${byId.username}`);
      return;
    }
    const all = await store.byType<User>("user");
    const match = all.find((x) => x.id === id);
    if (match) await store.delete("user", `name#${match.username}`);
  },
};

// ---------- Sponsors ----------
export const sponsors = {
  byId: (id: string) => store.get<Sponsor>("sponsor", id),
  all: () => store.byType<Sponsor>("sponsor"),
  create: (s: Omit<Sponsor, "id"> & { id?: string }) => {
    const id = s.id ?? newId();
    return store.put<Sponsor>({ ...s, id, pk: "sponsor", sk: id });
  },
  update: (id: string, set: Partial<Sponsor>) => store.update("sponsor", id, set),
  delete: (id: string) => store.delete("sponsor", id),
};

// ---------- States ----------
export const states = {
  byId: (id: string) => store.get<State>("state", id),
  all: () => store.byType<State>("state"),
  create: (s: Omit<State, "id"> & { id?: string }) => {
    const id = s.id ?? newId();
    return store.put<State>({ ...s, id, pk: "state", sk: id });
  },
  update: (id: string, set: Partial<State>) => store.update("state", id, set),
  delete: (id: string) => store.delete("state", id),
};

// ---------- Districts ----------
export const districts = {
  byId: (id: string) => store.get<District>("district", id),
  byState: (stateId: string) => store.byType<District>("district", { filter: "stateId = :s", values: { ":s": stateId } }),
  all: () => store.byType<District>("district"),
  create: (d: Omit<District, "id"> & { id?: string }) => {
    const id = d.id ?? newId();
    return store.put<District>({ ...d, id, pk: "district", sk: id });
  },
  update: (id: string, set: Partial<District>) => store.update("district", id, set),
  delete: (id: string) => store.delete("district", id),
};

// ---------- MSOs ----------
export const msos = {
  byId: (id: string) => store.get<Mso>("mso", id),
  byDistrict: (districtId: string) => store.byType<Mso>("mso", { filter: "districtId = :d", values: { ":d": districtId } }),
  all: () => store.byType<Mso>("mso"),
  create: (m: Omit<Mso, "id"> & { id?: string }) => {
    const id = m.id ?? newId();
    return store.put<Mso>({ ...m, id, pk: "mso", sk: id });
  },
  update: (id: string, set: Partial<Mso>) => store.update("mso", id, set),
  delete: (id: string) => store.delete("mso", id),
};

// ---------- Channels ----------
export const channels = {
  byId: (id: string) => store.get<Channel>("channel", id),
  all: () => store.byType<Channel>("channel"),
  create: (c: Omit<Channel, "id"> & { id?: string }) => {
    const id = c.id ?? newId();
    return store.put<Channel>({ ...c, id, pk: "channel", sk: id });
  },
  update: (id: string, set: Partial<Channel>) => store.update("channel", id, set),
  delete: (id: string) => store.delete("channel", id),
};

// ---------- Channel coverage links ----------
export const channelDistricts = {
  byChannel: (channelId: string) => store.byParent<ChannelDistrict>("chdist", channelId),
  /** Link rows carry channelId/districtId attributes; filter on them so entity
   * rows that happen to share the sk value are never matched. */
  byDistrict: (districtId: string) => store.scan<ChannelDistrict>("districtId = :d", { ":d": districtId }),
  create: (channelId: string, districtId: string): Promise<ChannelDistrict & Key> =>
    store.put({ pk: `chdist#${channelId}`, sk: districtId, channelId, districtId }),
  deleteForChannel: async (channelId: string) => {
    const rows = await store.byParent<Key>("chdist", channelId);
    await store.batchDelete(rows.map((r) => ({ pk: r.pk, sk: r.sk })));
  },
  deleteForDistrict: async (districtId: string) => {
    const rows = await store.scan<Key>("districtId = :d", { ":d": districtId });
    await store.batchDelete(rows.map((r) => ({ pk: r.pk, sk: r.sk })));
  },
};

export const channelMsos = {
  byChannel: (channelId: string) => store.byParent<ChannelMso>("chmso", channelId),
  byMso: (msoId: string) => store.scan<ChannelMso>("msoId = :m", { ":m": msoId }),
  create: (channelId: string, msoId: string): Promise<ChannelMso & Key> =>
    store.put({ pk: `chmso#${channelId}`, sk: msoId, channelId, msoId }),
  deleteForChannel: async (channelId: string) => {
    const rows = await store.byParent<Key>("chmso", channelId);
    await store.batchDelete(rows.map((r) => ({ pk: r.pk, sk: r.sk })));
  },
  deleteForMso: async (msoId: string) => {
    const rows = await store.scan<Key>("msoId = :m", { ":m": msoId });
    await store.batchDelete(rows.map((r) => ({ pk: r.pk, sk: r.sk })));
  },
};

// ---------- Campaigns ----------
export const campaigns = {
  byId: (id: string) => store.get<Campaign>("campaign", id),
  all: () => store.byType<Campaign>("campaign"),
  bySponsor: (sponsorId: string) => store.byType<Campaign>("campaign", { filter: "sponsorId = :s", values: { ":s": sponsorId } }),
  create: (c: Omit<Campaign, "id"> & { id?: string }) => {
    const id = c.id ?? newId();
    return store.put<Campaign>({ ...c, id, pk: "campaign", sk: id });
  },
  update: (id: string, set: Partial<Campaign>) => store.update("campaign", id, set),
  delete: (id: string) => store.delete("campaign", id),
};

// ---------- Seed lock ----------
export const seedLocks = {
  /** Returns true when the lock was claimed (first caller wins).
   * Uses a conditional put so concurrent seeders cannot both claim. */
  claim: async (): Promise<boolean> => {
    try {
      await store.putRawConditional({ pk: "seed", sk: "lock", at: nowIso() }, "attribute_not_exists(pk)");
      return true;
    } catch {
      return false;
    }
  },
  release: () => store.delete("seed", "lock"),
};
