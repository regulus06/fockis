/**
 * Fockis Connect submission flow with in-memory models: separate visit
 * records, duplicate protection, profile matching (never by name alone),
 * disabled forms, spam checks, private answers.
 */
// Services & Schedules is a separate module; these tests cover Connect only.
jest.mock('../schedules/schedules-public.service', () => ({ PublicScheduleService: class {} }));
import { Types } from "mongoose";
import { ConnectService, issueFormToken } from "./connect.service";

const orgId = new Types.ObjectId();
const ORG = { _id: orgId, name: "Grace Church", organizationType: "church", status: "active", createdByUserId: new Types.ObjectId() };

function chain(result: () => unknown) {
  const c: any = { select: () => c, lean: () => c, sort: () => c, limit: () => c, skip: () => c, exec: async () => result() };
  return c;
}
const matches = (doc: any, f: any): boolean =>
  Object.entries(f).every(([k, v]: [string, any]) => {
    if (k === "$or") return v.some((x: any) => matches(doc, x));
    if (v && typeof v === "object" && !(v instanceof Types.ObjectId) && !Array.isArray(v)) return true;
    return String(doc[k]) === String(v);
  });

function setup(settings: any = null, branches: any[] = [{ _id: new Types.ObjectId(), name: "Main", serviceTimes: ["Sunday 10:00"], timezone: "America/New_York" }]) {
  const visits: any[] = [];
  const visitors: any[] = [];
  const notified: string[] = [];
  const visitModel: any = {
    findOne: (f: any) => chain(() => visits.find((v) => matches(v, f)) ?? null),
    create: async (doc: any) => {
      if (visits.some((v) => v.dedupeKey === doc.dedupeKey)) throw Object.assign(new Error("dup"), { code: 11000 });
      visits.push({ ...doc, _id: new Types.ObjectId() });
    },
  };
  const visitorModel: any = {
    findOne: (f: any) => ({ exec: async () => visitors.find((v) => matches(v, f)) ?? null }),
    create: async (doc: any) => {
      const v = { visitCount: 0, ...doc, _id: new Types.ObjectId() };
      visitors.push(v);
      return v;
    },
    updateOne: (f: any, u: any) => ({
      exec: async () => {
        const v = visitors.find((x) => String(x._id) === String(f._id));
        if (u.$inc) v.visitCount += u.$inc.visitCount;
        if (u.$set) Object.assign(v, u.$set);
        if (u.$max) v.lastVisitAt = u.$max.lastVisitAt;
      },
    }),
    deleteOne: () => ({ exec: async () => undefined }),
  };
  const svc = new ConnectService(
    { findOne: () => chain(() => settings) } as any,
    visitorModel,
    visitModel,
    { findById: () => chain(() => ORG) } as any,
    { find: () => chain(() => branches) } as any,
    { find: () => chain(() => []) } as any,
    { models: {} } as any,
    {} as any,
    { create: async (n: any) => notified.push(n.recipientId) } as any,
  );
  return { svc, visits, visitors, notified };
}

const token = () => issueFormToken(String(orgId), Date.now() - 5_000);
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const card = (answers: any, extra: any = {}) => ({ formToken: token(), source: "qr", answers: { visitDate: today, firstTime: "yes", ...answers }, ...extra });

describe("Fockis Connect submit", () => {
  it("registers without an account and returns a short reference (not a database ID)", async () => {
    const { svc, visits, visitors } = setup();
    const r = await svc.submit(String(orgId), card({ firstName: "Marie", lastName: "Joseph", email: "marie@example.com" }), { ip: "1.1.1.1" });
    expect(r.received).toBe(true);
    expect(r.reference).toMatch(/^[A-Z0-9]{7}$/);
    expect(r.message).toMatch(/Thank you for visiting our church/);
    expect(visits).toHaveLength(1);
    expect(visits[0].source).toBe("qr");
    expect(visits[0].branchName).toBe("Main"); // single location preselected
    expect(visitors).toHaveLength(1);
  });

  it("a double tap gives back the same registration", async () => {
    const { svc, visits } = setup();
    const a = await svc.submit(String(orgId), card({ firstName: "Marie", lastName: "Joseph", email: "m@example.com" }), {});
    const b = await svc.submit(String(orgId), card({ firstName: "Marie", lastName: "Joseph", email: "m@example.com" }), {});
    expect(b.reference).toBe(a.reference);
    expect(b.duplicate).toBe(true);
    expect(visits).toHaveLength(1);
  });

  it("the same email on another day is a second visit for the same visitor", async () => {
    const { svc, visits, visitors } = setup();
    await svc.submit(String(orgId), card({ firstName: "Marie", lastName: "Joseph", email: "m@example.com" }), {});
    const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
    await svc.submit(String(orgId), card({ firstName: "Marie", lastName: "J.", email: "m@example.com", visitDate: yesterday, firstTime: "no" }), {});
    expect(visits).toHaveLength(2);
    expect(visitors).toHaveLength(1);
    expect(visitors[0].visitCount).toBe(2);
    expect(visitors[0].lastName).toBe("Joseph"); // never overwritten by a later form
  });

  it("never merges two people just because the names match", async () => {
    const { svc, visitors } = setup();
    await svc.submit(String(orgId), card({ firstName: "Jean", lastName: "Pierre", email: "a@example.com" }), {});
    await svc.submit(String(orgId), card({ firstName: "Jean", lastName: "Pierre", email: "b@example.com" }), {});
    await svc.submit(String(orgId), card({ firstName: "Jean", lastName: "Pierre" }), { ip: "2.2.2.2" });
    expect(visitors).toHaveLength(3);
  });

  it("refuses when the form is turned off", async () => {
    const { svc } = setup({ enabled: false });
    await expect(svc.submit(String(orgId), card({ firstName: "A", lastName: "B" }), {})).rejects.toThrow(/turned off/);
    await expect(svc.publicForm(String(orgId), {})).rejects.toThrow(/turned off/);
  });

  it("refuses bots (honeypot, no token, instant send)", async () => {
    const { svc, visits } = setup();
    await expect(svc.submit(String(orgId), card({ firstName: "A", lastName: "B" }, { website: "spam.com" }), {})).rejects.toThrow();
    await expect(svc.submit(String(orgId), card({ firstName: "A", lastName: "B" }, { formToken: "x" }), {})).rejects.toThrow(/expired/);
    await expect(svc.submit(String(orgId), card({ firstName: "A", lastName: "B" }, { formToken: issueFormToken(String(orgId)) }), {})).rejects.toThrow(/quick/);
    expect(visits).toHaveLength(0);
  });

  it("stores the prayer request apart and notifies staff", async () => {
    const { svc, visits, notified } = setup();
    await svc.submit(String(orgId), card({ firstName: "Ana", lastName: "Paul", interests: ["prayer"], prayerRequest: "Healing" }), {});
    expect(visits[0].privateResponses).toEqual([expect.objectContaining({ id: "prayerRequest", value: "Healing" })]);
    expect(visits[0].responses.some((r: any) => r.id === "prayerRequest")).toBe(false);
    await new Promise((r) => setTimeout(r, 10));
    expect(notified).toContain(String(ORG.createdByUserId));
  });

  it("the public form never contains visitor data and preselects a QR location", async () => {
    const branchId = new Types.ObjectId();
    const { svc } = setup(null, [
      { _id: branchId, name: "North", serviceTimes: ["Sunday 9:00"], timezone: "UTC" },
      { _id: new Types.ObjectId(), name: "South", serviceTimes: [], timezone: "UTC" },
    ]);
    const f = await svc.publicForm(String(orgId), { branch: String(branchId), service: "Sunday 9:00", source: "qr" });
    expect(f.preselect).toEqual(expect.objectContaining({ branchId: String(branchId), service: "Sunday 9:00" }));
    expect(f.source).toBe("qr");
    const bad = await svc.publicForm(String(orgId), { branch: "65f0000000000000000000ff", service: "Fake", source: "admin" });
    expect(bad.preselect.branchId).toBe("");
    expect(bad.preselect.service).toBe("");
    expect(bad.source).toBe("link");
    expect(JSON.stringify(f)).not.toMatch(/@|visitCount|responses/);
  });
});
