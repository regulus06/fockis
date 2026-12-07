/* eslint-disable @typescript-eslint/no-explicit-any */
import { Types } from "mongoose";

jest.mock("livekit-server-sdk", () => {
  const rooms: any[] = [];
  return {
    __rooms: rooms,
    RoomServiceClient: class {
      constructor(public url: string) {}
      async createRoom(o: any) {
        const existing = rooms.find((r) => r.name === o.name);
        if (existing) return existing;
        const r = { name: o.name, maxParticipants: o.maxParticipants, url: this.url };
        rooms.push(r);
        return r;
      }
    },
  };
});

import { InMemoryModel } from "../reports/testing/in-memory-model";
import { MeetingsService } from "./services/meetings.service";
import { MEETING_FULL_MESSAGE, capacityError, capacityPolicy, parseCapacity, registerPlanCapacityResolver, seatHolders, seatSummary } from "./meeting-capacity";
import { _resetOpenedRooms, ensureMeetingRoom, liveKitHttpUrl } from "./meeting-livekit-room";

const lk: any = jest.requireMock("livekit-server-sdk");

afterEach(() => {
  registerPlanCapacityResolver(null);
  delete process.env.MEETING_MAX_PARTICIPANTS;
});

describe("capacity rules", () => {
  it.each([2, 5, 10, 25, 50, 100, 500])("%i is accepted exactly", (n) => {
    expect(parseCapacity(n)).toEqual({ ok: true, value: n });
    expect(parseCapacity(String(n))).toEqual({ ok: true, value: n });
  });

  it.each([undefined, null, "", 0, 1, -5, 2.5, "3.7", "ten", NaN, true, [5], { n: 5 }, 10001])("%p is rejected", (v) => {
    expect(parseCapacity(v).ok).toBe(false);
  });

  it("no limit configured → any valid capacity; host included", async () => {
    const p = await capacityPolicy("u1");
    expect(p).toMatchObject({ min: 2, max: null, hostIncluded: true });
    expect(capacityError(300, p)).toBeNull();
  });

  it("plan limit gives the subscription message; the platform ceiling wins when lower", async () => {
    registerPlanCapacityResolver(async () => 25);
    const p = await capacityPolicy("u1");
    expect(p).toMatchObject({ max: 25, source: "plan" });
    expect(capacityError(25, p)).toBeNull();
    expect(capacityError(26, p)).toBe("Your current subscription allows up to 25 participants per meeting. Please select a smaller capacity or upgrade your plan.");
    process.env.MEETING_MAX_PARTICIPANTS = "20";
    const q = await capacityPolicy("u1");
    expect(q).toMatchObject({ max: 20, source: "infrastructure" });
  });

  it("seat summary counts connected people only and shows free spaces", () => {
    expect(seatSummary(10, 3)).toEqual({ maxParticipants: 10, connected: 3, available: 7, hostIncluded: true });
    expect(seatSummary(undefined, 3)).toEqual({ maxParticipants: null, connected: 3, available: null, hostIncluded: true });
  });

  it("when two people get in at once, the host and the earliest people keep their seats", () => {
    const keep = seatHolders([{ id: "late", isHost: false, joinedAt: 30 }, { id: "host", isHost: true, joinedAt: 50 }, { id: "early", isHost: false, joinedAt: 10 }], 2);
    expect([...keep].sort()).toEqual(["early", "host"]);
  });
});

/* ------------------------------------------------------------ service level */

class Q {
  constructor(private v: any) {}
  sort() { return this; }
  select() { return this; }
  lean() { return this; }
  limit() { return this; }
  populate() { return this; }
  exec() { return Promise.resolve(this.v); }
  then(a: any, b: any) { return Promise.resolve(this.v).then(a, b); }
}

/** Mongoose-like documents with save() for the join/admit flows. */
class DocModel extends InMemoryModel {
  wrap(d: any) {
    if (!d) return d;
    const self = this;
    Object.defineProperty(d, "save", { enumerable: false, configurable: true, value: async () => { const i = (self as any).docs.findIndex((x: any) => String(x._id) === String(d._id)); (self as any).docs[i] = d; return d; } });
    Object.defineProperty(d, "toObject", { enumerable: false, configurable: true, value: () => ({ ...d }) });
    return d;
  }
  async create(input: any) {
    const doc = await super.create({ ...input });
    const stored = (this as any).docs.find((x: any) => String(x._id) === String(doc._id));
    return this.wrap(stored);
  }
  findOne(filter: any): any {
    const q = super.findOne(filter);
    const run = async () => this.wrap(await q.exec());
    return { exec: run, then: (a: any, b: any) => run().then(a, b), lean: () => q, sort: () => ({ exec: run, then: (a: any, b: any) => run().then(a, b) }) };
  }
  findById(id: any): any {
    return this.findOne({ _id: id });
  }
}

function build() {
  const meetings = new DocModel("Meeting");
  const participants = new DocModel("MeetingParticipant");
  const none: any = { find: () => new Q([]), countDocuments: async () => 0, deleteMany: () => new Q({}), create: async () => ({}) };
  const svc = new (MeetingsService as any)(meetings, participants, none, none, none);
  return { svc, meetings, participants };
}

async function liveMeeting(t: ReturnType<typeof build>, max: number | undefined, over: any = {}) {
  const hostId = new Types.ObjectId();
  const m = await t.meetings.create({ topic: "Team", hostId, hostName: "Host", status: "live", startTime: new Date(Date.now() - 60_000), endTime: new Date(Date.now() + 3_600_000), maxParticipants: max, joinToken: "tok", security: { waitingRoomEnabled: false, allowJoinBeforeHost: true, muteParticipantsOnEntry: true }, ...over });
  return { m, hostId: String(hostId) };
}

const uid = () => new Types.ObjectId().toHexString();

describe("admission with the saved capacity", () => {
  it("capacity 3 = host + 2: the 4th person gets the clear 'meeting full' message", async () => {
    const t = build();
    const { m, hostId } = await liveMeeting(t, 3);
    await t.svc.join(String(m._id), hostId, "Host");
    await t.svc.join(String(m._id), uid(), "A");
    await t.svc.join(String(m._id), uid(), "B");
    await expect(t.svc.join(String(m._id), uid(), "C")).rejects.toThrow(MEETING_FULL_MESSAGE);
  });

  it("invited people are checked too (an invitation does not hold a seat)", async () => {
    const t = build();
    const { m, hostId } = await liveMeeting(t, 2);
    const invitee = uid();
    await t.participants.create({ meetingId: m._id, userId: new Types.ObjectId(invitee), displayName: "Inv", role: "participant", invited: true, invitationStatus: "accepted", admitted: false, waiting: false });
    await t.svc.join(String(m._id), hostId, "Host");
    await t.svc.join(String(m._id), uid(), "Walk-in");
    await expect(t.svc.join(String(m._id), invitee, "Inv")).rejects.toThrow(MEETING_FULL_MESSAGE);
  });

  it("reconnecting never takes a second seat; leaving frees the seat", async () => {
    const t = build();
    const { m, hostId } = await liveMeeting(t, 2);
    const a = uid();
    await t.svc.join(String(m._id), hostId, "Host");
    await t.svc.join(String(m._id), a, "A");
    await expect(t.svc.join(String(m._id), a, "A")).resolves.toMatchObject({ admitted: true }); // reconnect
    expect(t.participants.docs.filter((p: any) => String(p.userId) === a)).toHaveLength(1);
    const b = uid();
    await expect(t.svc.join(String(m._id), b, "B")).rejects.toThrow(MEETING_FULL_MESSAGE);
    await t.svc.leave(String(m._id), a);
    await expect(t.svc.join(String(m._id), b, "B")).resolves.toMatchObject({ admitted: true });
  });

  it("the host can always enter their own meeting", async () => {
    const t = build();
    const { m, hostId } = await liveMeeting(t, 2);
    await t.svc.join(String(m._id), uid(), "A");
    await t.svc.join(String(m._id), uid(), "B").catch(() => undefined);
    await expect(t.svc.join(String(m._id), hostId, "Host")).resolves.toMatchObject({ admitted: true });
  });

  it("10 people joining at the same moment into 5 seats: exactly 5 connected (host included)", async () => {
    const t = build();
    const { m, hostId } = await liveMeeting(t, 5);
    await t.svc.join(String(m._id), hostId, "Host");
    const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => t.svc.join(String(m._id), uid(), `P${i}`)));
    const connected = t.participants.docs.filter((p: any) => p.admitted === true && !p.leftAt);
    expect(connected).toHaveLength(5);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(4);
  });

  it("waiting room: admitting beyond capacity is refused", async () => {
    const t = build();
    const { m, hostId } = await liveMeeting(t, 2, { security: { waitingRoomEnabled: true, allowJoinBeforeHost: true, muteParticipantsOnEntry: true } });
    await t.svc.join(String(m._id), hostId, "Host");
    const a = uid();
    const b = uid();
    await t.svc.join(String(m._id), a, "A");
    await t.svc.join(String(m._id), b, "B").catch(() => undefined);
    const pa = t.participants.docs.find((p: any) => String(p.userId) === a);
    await t.svc.admitParticipant(String(m._id), hostId, String(pa.userId)).catch(async () => t.svc.admitParticipant(String(m._id), hostId, String(pa._id)));
    expect(t.participants.docs.filter((p: any) => p.admitted === true && !p.leftAt)).toHaveLength(2);
  });

  it("no capacity saved (older meetings) → no limit, as before", async () => {
    const t = build();
    const { m, hostId } = await liveMeeting(t, undefined);
    await t.svc.join(String(m._id), hostId, "Host");
    for (let i = 0; i < 12; i++) await t.svc.join(String(m._id), uid(), `P${i}`);
    expect(t.participants.docs.filter((p: any) => p.admitted)).toHaveLength(13);
  });
});

describe("saving the capacity", () => {
  it.each([2, 5, 10, 25, 50, 100])("resolve(%i) saves exactly that number", async (n) => {
    const t = build();
    await expect(t.svc.resolveRequestedCapacity("u1", n)).resolves.toBe(n);
  });

  it("over the plan limit → clear error, never a silent change", async () => {
    registerPlanCapacityResolver(async () => 25);
    const t = build();
    await expect(t.svc.resolveRequestedCapacity("u1", 50)).rejects.toThrow("Your current subscription allows up to 25 participants per meeting.");
  });

  it("missing on create: no limit (or the plan maximum when one applies); required on edit", async () => {
    const t = build();
    await expect(t.svc.resolveRequestedCapacity("u1", undefined)).resolves.toBeUndefined();
    registerPlanCapacityResolver(async () => 25);
    await expect(t.svc.resolveRequestedCapacity("u1", undefined)).resolves.toBe(25);
    await expect(t.svc.resolveRequestedCapacity("u1", undefined, true)).rejects.toThrow(/maximum number/);
  });
});

describe("LiveKit room", () => {
  beforeEach(() => {
    _resetOpenedRooms();
    lk.__rooms.length = 0;
    process.env.LIVEKIT_URL = "wss://fockis.livekit.cloud";
    process.env.LIVEKIT_API_KEY = "k";
    process.env.LIVEKIT_API_SECRET = "s";
  });

  it("is created with the meeting's saved capacity before anyone connects", async () => {
    const r = await ensureMeetingRoom("fockis-meeting-1", 25);
    expect(r).toMatchObject({ created: true, maxParticipants: 25 });
    expect(lk.__rooms[0]).toMatchObject({ name: "fockis-meeting-1", maxParticipants: 25, url: "https://fockis.livekit.cloud" });
  });

  it("an open room is not recreated; no capacity → 0 (LiveKit: no limit)", async () => {
    await ensureMeetingRoom("r2", null);
    await ensureMeetingRoom("r2", null);
    expect(lk.__rooms).toHaveLength(1);
    expect(lk.__rooms[0].maxParticipants).toBe(0);
  });

  it("without LiveKit settings it reports the problem instead of failing the request", async () => {
    delete process.env.LIVEKIT_URL;
    await expect(ensureMeetingRoom("r3", 5)).resolves.toMatchObject({ created: false, error: "LiveKit is not configured." });
  });

  it("converts the websocket URL for the room API", () => {
    expect(liveKitHttpUrl("wss://x.livekit.cloud/")).toBe("https://x.livekit.cloud");
  });
});
