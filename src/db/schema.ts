// DynamoDB item models. All entities live in one table keyed by pk/sk;
// related records reference each other by id (24-char hex string).
export type Sponsor = {
  id: string;
  name: string;
  email: string | null;
  contactNo: string | null;
  contactPerson: string | null;
  createdAt: string; // ISO timestamp
};

export type User = {
  id: string;
  username: string;
  passwordHash: string;
  name: string;
  role: "admin" | "sponsor";
  sponsorId: string | null;
};

export type State = { id: string; name: string };

export type District = { id: string; name: string; stateId: string };

export type Mso = { id: string; name: string; stateId: string; districtId: string; noBox: number };

export type Channel = {
  id: string;
  name: string;
  url: string;
  operatorName: string | null;
  operatorContact: string | null;
  operatorEmail: string | null;
  stateId: string | null;
  active: boolean;
  createdAt: string; // ISO timestamp
};

export type ChannelDistrict = { channelId: string; districtId: string };

export type ChannelMso = { channelId: string; msoId: string };

export type Campaign = {
  id: string;
  name: string;
  sponsorId: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  slot: number;
  stateIds: string[];
  districtIds: string[];
  channelIds: string[];
  createdAt: string; // ISO timestamp
};

export type SeedLock = { pk: string; at: string };
