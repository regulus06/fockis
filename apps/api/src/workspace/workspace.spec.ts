/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Personal Workspace — behaviour tests with in-memory collections (schema
 * defaults applied), stubbed external services (Fockis Meeting, mail
 * provider, notifications, subscriptions) and the real workspace services.
 */
import { BadRequestException, ConflictException, ForbiddenException, HttpException, NotFoundException } from "@nestjs/common";
import mongoose, { Types } from "mongoose";

import { InMemoryModel } from "../reports/testing/in-memory-model";

jest.mock("../subscriptions/schemas/subscription-plan.schema", () => ({ SubscriptionPlanConfig: { name: "SubscriptionPlanConfig" }, SubscriptionPlanConfigSchema: {} }));
jest.mock("../subscriptions/services/subscription.service", () => ({ SubscriptionsService: class {} }));
jest.mock("../meetings/services/meetings.service", () => ({ MeetingsService: class {} }));
jest.mock("../notifications/notifications.service", () => ({ NotificationsService: class {} }));
import { WsAccessService } from "./ws.access.service";
import { WsAdminService } from "./ws.admin.service";
import { WsJobsService } from "./ws.jobs.service";
import { WsMailService } from "./ws.mail.service";
import { WsMeetingsService } from "./ws.meetings.service";
import { WsRecordsService } from "./ws.records.service";
import { WS_SCHEMAS } from "./ws.schemas";
import { WsStore } from "./ws.store";
import { lastValueFrom, throwError } from "rxjs";
import { isCollectionLimit, WsDbLimitInterceptor } from "./ws.errors";
import { formatInZone, nextOccurrence, renderTemplate, sanitizeHtml, zoneParts } from "./ws.template";

process.env.FRONTEND_URL = "https://fockis.test";
process.env.JWT_SECRET = "test-secret-for-links";
process.env.MAIL_FROM = "Fockis <noreply@fockis.test>";

class Mem extends InMemoryModel {
  private M: any;
  constructor(name: string, schema: mongoose.Schema | null, unique: string[][] = []) {
    super(name, unique);
    this.M = schema ? (mongoose.models[name] ?? mongoose.model(name, schema)) : null;
  }
  private defaults(): any {
    return this.M ? new this.M({}).toObject() : {};
  }
  async create(input: any) {
    return super.create(this.M ? new this.M(input).toObject() : input);
  }
  updateOne(filter: any, update: any, opts?: { upsert?: boolean }): any {
    if (!opts?.upsert) return super.updateOne(filter, update);
    const self = this;
    const run = async () => {
      const existed = (self as any).docs.some((d: any) => require("../reports/testing/in-memory-model").matches(d, filter));
      const doc = await super.findOneAndUpdate(filter, update, { upsert: true, new: true }).exec();
      if (!existed && doc) {
        const stored = (self as any).docs.find((d: any) => String(d._id) === String(doc._id));
        const def = self.defaults();
        for (const [k, v] of Object.entries(def)) if (stored[k] === undefined && k !== "_id") stored[k] = v;
      }
      return { matchedCount: existed ? 1 : 0, modifiedCount: 1, upsertedCount: existed ? 0 : 1 };
    };
    return { exec: run, then: (a: any, b: any) => run().then(a, b) };
  }
  distinct(field: string, filter: any = {}) {
    const { matches } = require("../reports/testing/in-memory-model");
    const run = async () => [...new Map((this as any).docs.filter((d: any) => matches(d, filter)).map((d: any) => [String(d[field]), d[field]])).values()];
    return { exec: run, then: (a: any, b: any) => run().then(a, b) };
  }
}

const UNIQUE: Record<string, string[][]> = {
  WsMeeting: [["owner", "idemKey"]],
  WsEmail: [["owner", "idemKey"]],
  WsConsent: [["owner", "email", "purpose"]],
  WsUsage: [["userId", "key", "period"]],
  WsConfig: [["key"]],
  WsUserAccess: [["userId"]],
  WsPrefs: [["owner"]],
};

function setup(opts: { mode?: string; plans?: any; subs?: Record<string, any>; meetingFails?: boolean } = {}) {
  const m: Record<string, Mem> = {};
  for (const { name, schema } of WS_SCHEMAS) m[name] = new Mem(name, schema as mongoose.Schema, UNIQUE[name] ?? []);
  // WsTask sourceKey uniqueness only for strings: emulate by key including owner.
  (m.WsTask as any).uniqueIndexes = [];
  const users = new Mem("User", null);
  const planModel = new Mem("SubscriptionPlanConfigTest", null);
  const subs: Record<string, any> = opts.subs ?? {};
  const subscriptions = { getSubscription: async (uid: string) => subs[uid] ?? { plan: "BASIC", status: "ACTIVE" } };
  const notifications: any[] = [];
  const sent: any[] = [];
  const mailer: any = { configured: () => true, send: jest.fn(async (msg: any) => (sent.push(msg), { ok: true, providerId: `p${sent.length}` })) };
  const fockisCalls: any[] = [];
  const fockis: any = {
    fail: Boolean(opts.meetingFails),
    create: jest.fn(async (_uid: string, _name: string, dto: any) => {
      if (fockis.fail) throw new Error("meeting service down");
      const id = new Types.ObjectId().toHexString();
      fockisCalls.push({ op: "create", id, dto });
      return { id, joinLink: `/meet/tok${id.slice(-6)}` };
    }),
    update: jest.fn(async (id: string, _u: string, dto: any) => (fockisCalls.push({ op: "update", id, dto }), {})),
    cancel: jest.fn(async (id: string) => (fockisCalls.push({ op: "cancel", id }), { success: true })),
  };
  const conn: any = { models: { User: users, Subscription: null } };
  const store = new WsStore(conn, m.WsContact as any, m.WsMeeting as any, m.WsNote as any, m.WsTask as any, m.WsTemplate as any, m.WsSignature as any, m.WsEmail as any, m.WsReminder as any, m.WsConsent as any, m.WsSelection as any, m.WsDraft as any, m.WsActivity as any, m.WsPrefs as any, m.WsAdminAudit as any, { create: async (n: any) => notifications.push(n) } as any);
  const access = new WsAccessService(m.WsConfig as any, m.WsUserAccess as any, m.WsUsage as any, planModel as any, subscriptions as any);
  const records = new WsRecordsService(store, access);
  const mail = new WsMailService(store, access, records);
  const jobs = new WsJobsService(store, access, mail, mailer, records);
  const meetings = new WsMeetingsService(store, access, records, mail, jobs, fockis);
  const admin = new WsAdminService(store, access, mail, records, jobs, m.WsConfig as any, m.WsUserAccess as any, m.WsUsage as any, planModel as any);
  const owner = new Types.ObjectId().toHexString();
  const other = new Types.ObjectId().toHexString();
  users.docs.push({ _id: new Types.ObjectId(owner), firstName: "Elince", lastName: "Regulus", username: "elince", email: "elince@fockis.test" });
  const actor = { id: owner, role: "user" };
  const cfg = async (patch: any) => {
    await (m.WsConfig as any).updateOne({ key: "global" }, { $set: patch, $setOnInsert: { key: "global" } }, { upsert: true }).exec();
    access.invalidate();
  };
  return { m, store, access, records, mail, jobs, meetings, admin, owner, other, actor, notifications, sent, mailer, fockis, fockisCalls, planModel, users, subs, cfg };
}

const future = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const past = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

function meetingBody(over: any = {}) {
  return {
    idemKey: `k-${Math.random()}`,
    participants: [{ firstName: "Jean", lastName: "Pierre", email: "jean.pierre@example.com", phone: "+1 (937) 555-0142", organization: "Fockis Community Church", title: "Pastor", consent: { thank_you: true, confirmation: true, reminders: true } }],
    autoSaveContacts: true,
    meeting: { startsAt: past(2), durationMin: 60, timezone: "America/New_York", method: "in_person", location: "Office", reason: "project_presentation", outcome: "interested", notes: "Private: budget is tight." },
    actions: [{ key: "send_information", createTask: true }, { key: "prepare_a_proposal", createTask: true, dueAt: future(48) }],
    followUp: { answer: "no" },
    thankYou: { send: true, when: "now" },
    ...over,
  };
}

/* ======================================================================== */

describe("template engine", () => {
  const tpl = { subject: "Thank You for Your Time", body: "<p>Hello {{contact.firstName}},</p><p>Discuss {{meeting.reason}}.</p>{{#if nextMeeting.date}}<p>Next: {{nextMeeting.date}} at {{nextMeeting.time}}</p>{{/if}}{{#if nextMeeting.link}}<p>{{nextMeeting.link}}</p>{{/if}}<p>{{sender.signature}}</p>" };

  it("personalizes the same saved template for each recipient (Jean, then Marie)", () => {
    const a = renderTemplate(tpl, { "contact.firstName": "Jean", "meeting.reason": "the Fockis platform", "sender.signature": "<b>Elince Regulus</b>" });
    const b = renderTemplate(tpl, { "contact.firstName": "Marie", "meeting.reason": "the Fockis platform", "sender.signature": "<b>Elince Regulus</b>" });
    expect(a.html).toContain("Hello Jean,");
    expect(b.html).toContain("Hello Marie,");
    expect(tpl.body).toContain("{{contact.firstName}}"); // template itself unchanged
  });

  it("omits conditional sections, never prints undefined, reports missing and unknown fields", () => {
    const r = renderTemplate({ subject: "Hi {{contact.firstName}}", body: tpl.body + "<p>{{contact.age}}</p>" }, { "contact.firstName": "Jean", "sender.signature": "x" });
    expect(r.html).not.toMatch(/undefined|null|Next:|\{\{/);
    expect(r.missing).toEqual(["meeting.reason"]);
    expect(r.unknown).toEqual(["contact.age"]);
  });

  it("uses a fallback greeting when the name is unknown", () => {
    expect(renderTemplate({ subject: "s", body: "<p>Hello {{contact.firstName}},</p>" }, {}).html).toContain("Hello there,");
  });

  it("escapes values, strips scripts and blocks header injection", () => {
    const r = renderTemplate({ subject: "Hi {{contact.firstName}}\r\nBcc: evil@x.com", body: "<p onclick=\"x()\">{{contact.firstName}}</p><script>alert(1)</script><a href=\"javascript:alert(1)\">x</a>" }, { "contact.firstName": "<img src=x onerror=alert(1)>" });
    expect(r.html).not.toMatch(/<script|<img|onclick|javascript:/);
    expect(r.html).toContain("&lt;img");
    expect(r.subject).not.toMatch(/[\r\n]/);
    expect(sanitizeHtml('<p style="text-align:center;color:red">a</p>')).toBe('<p style="text-align:center">a</p>');
  });
});

describe("recurrence and time zones", () => {
  it("keeps 9:00 local time across the March DST change (America/New_York)", () => {
    const start = new Date("2026-03-04T14:00:00Z"); // 9:00 EST
    const r = { freq: "weekly" as const, interval: 1, localTime: "09:00" };
    const n1 = nextOccurrence(start, r, "America/New_York", 1) as Date;
    const n2 = nextOccurrence(n1, r, "America/New_York", 2) as Date;
    expect(n1.toISOString()).toBe("2026-03-11T13:00:00.000Z"); // 9:00 EDT
    expect(zoneParts(n2, "America/New_York").hh).toBe(9);
  });

  it("monthly on the 31st uses the last day of shorter months; count and until end the series", () => {
    const jan31 = new Date("2026-01-31T15:00:00Z");
    const feb = nextOccurrence(jan31, { freq: "monthly", dayOfMonth: 31, localTime: "10:00" }, "America/New_York", 1) as Date;
    expect(zoneParts(feb, "America/New_York")).toMatchObject({ m: 2, d: 28, hh: 10 });
    expect(nextOccurrence(jan31, { freq: "daily", count: 3 }, "UTC", 3)).toBeNull();
    expect(nextOccurrence(jan31, { freq: "daily", until: new Date("2026-01-31T23:00:00Z") }, "UTC", 1)).toBeNull();
  });

  it("formats in the recipient's language", () => {
    expect(formatInZone(new Date("2026-12-17T19:00:00Z"), "America/New_York", "date", "fr")).toMatch(/jeudi 17 décembre 2026/);
  });
});

describe("meeting save workflow", () => {
  it("saves the contact automatically, creates tasks, records permission and queues a personalized thank you", async () => {
    const t = setup();
    const res: any = await t.meetings.save(t.actor, t.owner, meetingBody());
    expect(res.meeting.kind).toBe("record");
    expect(res.meeting.status).toBe("completed");
    expect(t.m.WsContact.docs).toHaveLength(1);
    expect(t.m.WsContact.docs[0]).toMatchObject({ firstName: "Jean", emailNorm: "jean.pierre@example.com", phoneNorm: "19375550142" });
    expect(t.m.WsTask.docs).toHaveLength(2);
    const emails = t.m.WsEmail.docs;
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ category: "thank_you", status: "scheduled", to: "jean.pierre@example.com" });
    expect(emails[0].html).toContain("Hello Jean,");
    expect(emails[0].html).not.toContain("budget is tight"); // private notes never go out
    expect(t.m.WsConsent.docs.map((c: any) => c.purpose).sort()).toEqual(["confirmation", "reminders", "thank_you"]);
    expect(t.fockis.create).not.toHaveBeenCalled(); // no room for a past meeting
    expect(res.meeting.ops.find((o: any) => o.op === "contact").detail).toMatch(/saved to My Contacts/);
  });

  it("is idempotent: the same save key returns the first result without duplicating anything", async () => {
    const t = setup();
    const body = meetingBody();
    const a: any = await t.meetings.save(t.actor, t.owner, body);
    const b: any = await t.meetings.save(t.actor, t.owner, body);
    expect(b.duplicate).toBe(true);
    expect(b.meeting.id).toBe(a.meeting.id);
    expect(t.m.WsMeeting.docs).toHaveLength(1);
    expect(t.m.WsEmail.docs).toHaveLength(1);
    expect(t.m.WsTask.docs).toHaveLength(2);
  });

  it("links an existing contact instead of creating a duplicate; never overwrites existing details", async () => {
    const t = setup();
    await t.meetings.save(t.actor, t.owner, meetingBody());
    await t.meetings.save(t.actor, t.owner, meetingBody({ participants: [{ firstName: "J.", email: "JEAN.PIERRE@example.com", organization: "Other Org" }], thankYou: { send: false } }));
    expect(t.m.WsContact.docs).toHaveLength(1);
    expect(t.m.WsContact.docs[0].organization).toBe("Fockis Community Church");
    expect(t.m.WsMeeting.docs[1].participants[0].contactStatus).toBe("linked");
  });

  it("asks the user to choose when email and phone match different contacts — and writes nothing", async () => {
    const t = setup();
    await t.records.createContact(t.actor, t.owner, { firstName: "Jean", email: "jean@a.com" });
    await t.records.createContact(t.actor, t.owner, { firstName: "Marie", phone: "+1 555 000 1111" });
    await expect(t.meetings.save(t.actor, t.owner, meetingBody({ participants: [{ firstName: "X", email: "jean@a.com", phone: "15550001111" }], thankYou: { send: false } }))).rejects.toBeInstanceOf(ConflictException);
    expect(t.m.WsMeeting.docs).toHaveLength(0);
    expect(t.m.WsContact.docs).toHaveLength(2);
  });

  it("with automatic saving off, keeps the participant in the meeting only", async () => {
    const t = setup();
    await t.meetings.save(t.actor, t.owner, meetingBody({ autoSaveContacts: false, thankYou: { send: false } }));
    expect(t.m.WsContact.docs).toHaveLength(0);
    expect(t.m.WsMeeting.docs[0].participants[0]).toMatchObject({ name: "Jean Pierre", contactStatus: "not_saved", contactId: null });
  });

  it("sends no email without the person's permission (consent unchecked)", async () => {
    const t = setup();
    await expect(t.meetings.save(t.actor, t.owner, meetingBody({ participants: [{ firstName: "Jean", email: "jean@a.com" }] }))).rejects.toBeInstanceOf(BadRequestException);
    await t.meetings.save(t.actor, t.owner, meetingBody({ participants: [{ firstName: "Jean", email: "jean@a.com", consent: { thank_you: false } }], thankYou: { send: false } }));
    expect(t.m.WsEmail.docs).toHaveLength(0);
  });

  it('"No action required" cannot be combined with other actions', async () => {
    const t = setup();
    await expect(t.meetings.save(t.actor, t.owner, meetingBody({ actions: [{ key: "no_action_required" }, { key: "send_pricing" }] }))).rejects.toBeInstanceOf(BadRequestException);
  });

  it("online follow-up: creates the real Fockis Meeting, puts the actual link in one combined thank-you + confirmation email with a calendar invite, and schedules reminders", async () => {
    const t = setup();
    const res: any = await t.meetings.save(
      t.actor,
      t.owner,
      meetingBody({
        followUp: { answer: "yes", startsAt: future(72), durationMin: 60, timezone: "America/New_York", method: "fockis_meeting", confirmation: { send: true }, reminders: { me: [1440, 60], contact: [60] } },
        thankYou: { send: true, when: "now", combine: true },
      }),
    );
    expect(t.fockis.create).toHaveBeenCalledTimes(1);
    const created = t.fockisCalls[0];
    expect(created.dto).toMatchObject({ visibility: "private", requireApproval: true });
    const next = res.nextMeeting;
    expect(next.joinLink).toBe(`https://fockis.test/meet/tok${created.id.slice(-6)}`);
    const emails = t.m.WsEmail.docs;
    expect(emails).toHaveLength(1); // combined, no duplicate confirmation
    expect(emails[0].html).toContain(next.joinLink);
    expect(emails[0].html).toContain("Join Fockis Meeting");
    expect(emails[0].ics).toContain("BEGIN:VEVENT");
    expect(emails[0].ics).toContain(`UID:ws-${next.id}@fockis.com`);
    const rem = t.m.WsReminder.docs;
    expect(rem.map((r: any) => r.recipients).sort()).toEqual(["contact", "me", "me"]);
    expect(res.meeting.nextMeetingId).toBe(next.id);
  });

  it("no follow-up: no appointment and no online meeting room", async () => {
    const t = setup();
    const res: any = await t.meetings.save(t.actor, t.owner, meetingBody());
    expect(res.nextMeeting).toBeNull();
    expect(t.m.WsMeeting.docs).toHaveLength(1);
    expect(t.fockis.create).not.toHaveBeenCalled();
  });

  it("partial failure: the record is saved, no confirmation without a real link, and retry completes only what failed", async () => {
    const t = setup({ meetingFails: true });
    const res: any = await t.meetings.save(t.actor, t.owner, meetingBody({ followUp: { answer: "yes", startsAt: future(72), method: "fockis_meeting", confirmation: { send: true } }, thankYou: { send: true } }));
    expect(res.meeting.status).toBe("completed");
    expect(res.nextMeeting.joinLink).toBeNull();
    expect(res.nextMeeting.ops.find((o: any) => o.op === "fockis_meeting").status).toBe("failed");
    expect(t.m.WsEmail.docs.map((e: any) => e.category)).toEqual(["thank_you"]);
    t.fockis.fail = false;
    const after: any = await t.meetings.retry(t.actor, t.owner, res.nextMeeting.id, "fockis_meeting");
    expect(after.meeting.joinLink).toMatch(/^https:\/\/fockis\.test\/meet\//);
    expect(t.m.WsEmail.docs.map((e: any) => e.category).sort()).toEqual(["confirmation", "thank_you"]);
    await t.meetings.retry(t.actor, t.owner, res.nextMeeting.id, "fockis_meeting");
    expect(t.fockis.create).toHaveBeenCalledTimes(2); // 1 failed + 1 success, none after
    expect(t.m.WsEmail.docs).toHaveLength(2);
  });

  it("rescheduling keeps the online link, replaces reminders and sends an updated invitation; cancelling keeps the original meeting", async () => {
    const t = setup();
    const res: any = await t.meetings.save(t.actor, t.owner, meetingBody({ thankYou: { send: false }, followUp: { answer: "yes", startsAt: future(72), method: "fockis_meeting", confirmation: { send: true }, reminders: { me: [60] } } }));
    const id = res.nextMeeting.id;
    const link = res.nextMeeting.joinLink;
    const moved: any = await t.meetings.reschedule(t.actor, t.owner, id, { startsAt: future(96) });
    expect(moved.meeting.joinLink).toBe(link);
    expect(t.fockisCalls.find((c: any) => c.op === "update")).toBeTruthy();
    expect(t.m.WsReminder.docs.filter((r: any) => r.status === "cancelled")).toHaveLength(1);
    expect(t.m.WsReminder.docs.filter((r: any) => r.status === "active")).toHaveLength(1);
    const resched = t.m.WsEmail.docs.find((e: any) => e.category === "rescheduling");
    expect(resched.ics).toContain("SEQUENCE:1");
    await t.meetings.cancel(t.actor, t.owner, id, {});
    expect(t.fockisCalls.find((c: any) => c.op === "cancel")).toBeTruthy();
    expect(t.m.WsMeeting.docs.find((x: any) => String(x._id) === res.meeting.id)).toMatchObject({ status: "completed", followUp: "later" });
    expect(t.m.WsEmail.docs.find((e: any) => e.category === "cancellation").ics).toContain("METHOD:CANCEL");
    expect(t.m.WsReminder.docs.every((r: any) => r.status === "cancelled")).toBe(true);
  });

  it("never exposes another user's records", async () => {
    const t = setup();
    const res: any = await t.meetings.save(t.actor, t.owner, meetingBody());
    await expect(t.meetings.detail(t.other, res.meeting.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(t.records.contactDetail(t.other, res.meeting.contactId)).rejects.toBeInstanceOf(NotFoundException);
    expect((await t.records.listContacts(t.other, {})).total).toBe(0);
  });
});

describe("saved templates", () => {
  it("a template saved as my default is used automatically for the next meetings, personalized each time", async () => {
    const t = setup();
    await t.mail.saveTemplate(t.actor, t.owner, { id: "sys:thank_you_professional", mode: "default", category: "thank_you", name: "My Thank You", subject: "Thanks {{contact.firstName}}!", body: "<p>Hello {{contact.firstName}}, great to meet you.</p><p>{{sender.signature}}</p>" });
    await t.meetings.save(t.actor, t.owner, meetingBody());
    await t.meetings.save(t.actor, t.owner, meetingBody({ participants: [{ firstName: "Marie", email: "marie@example.com", consent: { thank_you: true } }] }));
    const [a, b] = t.m.WsEmail.docs;
    expect(a.subject).toBe("Thanks Jean!");
    expect(b.subject).toBe("Thanks Marie!");
    const mine = t.m.WsTemplate.docs[0];
    expect(mine.body).toContain("{{contact.firstName}}");
    expect(mine.isDefault).toBe(true);
    // Restore original keeps my template but puts back the system text.
    await t.mail.restoreTemplate(t.owner, String(mine._id));
    expect(t.m.WsTemplate.docs[0].subject).toBe("Thank You for Your Time");
  });

  it("rejects unknown fields and previews without sending", async () => {
    const t = setup();
    await expect(t.mail.saveTemplate(t.actor, t.owner, { category: "thank_you", name: "x", subject: "s", body: "<p>{{contact.password}}</p>" })).rejects.toBeInstanceOf(BadRequestException);
    const p = await t.mail.preview(t.owner, { subject: "Hi", body: "<p>Hello {{contact.firstName}}</p>", contact: { firstName: "Jean" }, nextMeeting: { startsAt: future(5), method: "fockis_meeting", timezone: "UTC" } });
    expect(p.html).toContain("Hello Jean");
    expect(p.preview).toBe(true);
    expect(t.m.WsEmail.docs).toHaveLength(0);
    expect(t.mailer.send).not.toHaveBeenCalled();
  });
});

describe("access policies and subscriptions", () => {
  it("free access: everyone can save", async () => {
    const t = setup();
    await t.cfg({ mode: "free" });
    await expect(t.meetings.save(t.actor, t.owner, meetingBody())).resolves.toBeTruthy();
  });

  it("subscription required on Save: forms open, save refused with the form kept as a draft, nothing created", async () => {
    const t = setup();
    await t.cfg({ mode: "subscription_save", plans: { GOLDEN: { features: ["meetings", "contacts", "contact_autosave", "tasks", "thank_you_emails"], limits: {} } } });
    const summary = await t.access.summary(t.actor, t.owner);
    expect(summary.features.meetings.canView).toBe(true);
    expect(summary.features.meetings.canWrite).toBe(false);
    expect(summary.notice).toMatch(/required when you save/);
    let err: any;
    try {
      await t.meetings.save(t.actor, t.owner, meetingBody({ form: { contact: { firstName: "Jean" } } }));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(402);
    expect(err.getResponse().draftId).toBeTruthy();
    expect(t.m.WsMeeting.docs).toHaveLength(0);
    expect(t.m.WsContact.docs).toHaveLength(0);
    expect(t.m.WsDraft.docs[0].data).toEqual({ contact: { firstName: "Jean" } });
    // Existing eligible subscriber: saves immediately, never asked to pay again.
    t.subs[t.owner] = { plan: "GOLDEN", status: "ACTIVE" };
    await expect(t.meetings.save(t.actor, t.owner, meetingBody())).resolves.toBeTruthy();
    // Expired subscription: records remain readable, new saves refused.
    t.subs[t.owner] = { plan: "GOLDEN", status: "EXPIRED" };
    await expect(t.meetings.list(t.owner, {})).resolves.toMatchObject({ total: 1 });
    await expect(t.meetings.save(t.actor, t.owner, meetingBody())).rejects.toBeInstanceOf(HttpException);
  });

  it("subscription required on entry blocks viewing; read-only allows viewing only", async () => {
    const t = setup();
    await t.cfg({ mode: "subscription_entry" });
    await expect(t.access.require(t.actor, t.owner, ["notes"], "view")).rejects.toBeInstanceOf(HttpException);
    await t.cfg({ mode: "read_only" });
    await expect(t.access.require(t.actor, t.owner, ["notes"], "view")).resolves.toBeUndefined();
    await expect(t.records.createNote(t.actor, t.owner, { title: "x" })).rejects.toBeInstanceOf(HttpException);
  });

  it("limited free usage counts saved activities atomically", async () => {
    const t = setup();
    await t.cfg({ mode: "limited_free", freeActivities: 1 });
    await t.meetings.save(t.actor, t.owner, meetingBody({ thankYou: { send: false } }));
    await expect(t.meetings.save(t.actor, t.owner, meetingBody({ thankYou: { send: false } }))).rejects.toMatchObject({ response: { code: "FREE_LIMIT_REACHED" } });
  });

  it("an individual grant bypasses the subscription; suspension and global disable override grants", async () => {
    const t = setup();
    await t.cfg({ mode: "subscription_entry" });
    await t.admin.setUserAccess(t.owner, t.owner, { status: "granted", reason: "beta tester" });
    await expect(t.access.require(t.actor, t.owner, ["meetings"])).resolves.toBeUndefined();
    await t.admin.setUserAccess(t.owner, t.owner, { status: "suspended", reason: "abuse" });
    await expect(t.access.require(t.actor, t.owner, ["meetings"], "view")).rejects.toMatchObject({ response: { code: "ACCESS_SUSPENDED" } });
    await t.admin.setUserAccess(t.owner, t.owner, { status: "granted", reason: "ok" });
    await t.cfg({ availability: "disabled" });
    await expect(t.access.require(t.actor, t.owner, ["meetings"], "view")).rejects.toMatchObject({ response: { code: "WORKSPACE_DISABLED" } });
  });

  it("a disabled feature is refused by the API even if the screen still shows it (scheduled emails)", async () => {
    const t = setup();
    await t.cfg({ features: { scheduled_emails: { enabled: false, visibility: "hidden" } } });
    await expect(t.mail.createScheduled(t.actor, t.owner, { recipients: [{ email: "a@b.com" }], subject: "s", body: "<p>x</p>", action: "send_now" })).rejects.toMatchObject({ response: { code: "FEATURE_DISABLED" } });
    // dependent feature off too
    await t.cfg({ features: { meetings: { enabled: false } } });
    await expect(t.access.require(t.actor, t.owner, ["thank_you_emails"])).rejects.toMatchObject({ response: { code: "DEPENDENCY_DISABLED" } });
  });

  it("usage limits hold under concurrent requests", async () => {
    const t = setup();
    await t.cfg({ defaultLimits: { contacts: 2 } });
    const results = await Promise.allSettled([1, 2, 3, 4, 5].map((i) => t.records.createContact(t.actor, t.owner, { firstName: `P${i}`, email: `p${i}@x.com` })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(t.m.WsContact.docs).toHaveLength(2);
  });
});

describe("background delivery", () => {
  async function queued(t: ReturnType<typeof setup>) {
    await t.meetings.save(t.actor, t.owner, meetingBody());
    return t.m.WsEmail.docs[0];
  }

  it("sends due emails once (claim + idempotency key)", async () => {
    const t = setup();
    await queued(t);
    await Promise.all([t.jobs.processEmails(), t.jobs.processEmails()]);
    expect(t.sent).toHaveLength(1);
    expect(t.m.WsEmail.docs[0].status).toBe("sent");
    expect(t.sent[0].idempotencyKey).toContain(t.m.WsEmail.docs[0].idemKey);
  });

  it("re-checks permission at send time: a withdrawn permission cancels the email", async () => {
    const t = setup();
    const e = await queued(t);
    await t.records.setConsent(t.owner, { email: e.to, purpose: "thank_you", granted: false });
    expect(t.m.WsEmail.docs[0]).toMatchObject({ status: "cancelled", statusReason: "Permission withdrawn" });
    await t.jobs.processEmails();
    expect(t.sent).toHaveLength(0);
  });

  it("never sends outdated emails after an outage or pause", async () => {
    const t = setup();
    await queued(t);
    t.m.WsEmail.docs[0].sendAt = new Date(Date.now() - 24 * 3_600_000);
    await t.cfg({ emailPaused: true });
    await t.jobs.processEmails();
    expect(t.m.WsEmail.docs[0].status).toBe("scheduled");
    await t.cfg({ emailPaused: false });
    await t.jobs.processEmails();
    expect(t.m.WsEmail.docs[0].status).toBe("skipped");
    expect(t.sent).toHaveLength(0);
  });

  it("retries provider failures with backoff; uncertain deliveries are not resent automatically", async () => {
    const t = setup();
    await queued(t);
    t.mailer.send.mockResolvedValueOnce({ ok: false, retryable: true, uncertain: false, error: "Resend 503" });
    await t.jobs.processEmails();
    expect(t.m.WsEmail.docs[0].status).toBe("scheduled");
    expect(new Date(t.m.WsEmail.docs[0].sendAt).getTime()).toBeGreaterThan(Date.now());
    t.m.WsEmail.docs[0].sendAt = new Date();
    t.mailer.send.mockResolvedValueOnce({ ok: false, retryable: false, uncertain: true, error: "socket closed" });
    await t.jobs.processEmails();
    expect(t.m.WsEmail.docs[0].status).toBe("failed");
    expect(t.m.WsEmail.docs[0].lastError).toMatch(/uncertain/);
    await expect(t.admin.emailJobAction(t.owner, String(t.m.WsEmail.docs[0]._id), "retry", "ops")).rejects.toBeInstanceOf(BadRequestException);
  });

  it("subscription ended: the configured policy pauses future communications", async () => {
    const t = setup();
    await queued(t);
    await t.cfg({ mode: "subscription_save", expiredPolicy: "pause" });
    await t.jobs.processEmails();
    expect(t.m.WsEmail.docs[0].status).toBe("paused");
    expect(t.sent).toHaveLength(0);
  });

  it("personal reminders reach me without any consent; recurring reminders move to the next occurrence; cancelled meetings stop reminders", async () => {
    const t = setup();
    const r = await t.jobs.createReminder(t.actor, t.owner, { title: "Call Jean", fireAt: future(1), recurrence: { freq: "daily" }, channels: ["notification"] });
    const doc = t.m.WsReminder.docs[0];
    doc.fireAt = new Date(Date.now() - 60_000);
    await t.jobs.processReminders();
    expect(t.notifications.map((n) => n.title)).toEqual(["Reminder: Call Jean"]);
    expect(new Date(t.m.WsReminder.docs[0].fireAt).getTime()).toBeGreaterThan(Date.now());
    expect(t.m.WsReminder.docs[0]).toMatchObject({ status: "active", occurrences: 1 });
    await t.jobs.actOnReminder(t.actor, t.owner, r.id, "pause", {});
    expect(t.m.WsReminder.docs[0].status).toBe("paused");
    const res: any = await t.meetings.save(t.actor, t.owner, meetingBody({ thankYou: { send: false }, followUp: { answer: "yes", startsAt: future(48), method: "in_person", reminders: { me: [60] } } }));
    await t.meetings.cancel(t.actor, t.owner, res.nextMeeting.id, { notify: false });
    expect(t.m.WsReminder.docs.filter((x: any) => String(x.meetingId) === res.nextMeeting.id).every((x: any) => x.status === "cancelled")).toBe(true);
  });
});

describe("recipient links and administration", () => {
  it("opt-out link withdraws permission and cancels pending emails; tampered links are rejected", async () => {
    const t = setup();
    await t.meetings.save(t.actor, t.owner, meetingBody({ thankYou: { send: true, when: "tomorrow" } }));
    const token = t.mail.token({ o: t.owner, e: "jean.pierre@example.com", a: "optout" }, 30);
    await expect(t.mail.recipientAction(token.slice(0, -2) + "xx", true)).rejects.toBeInstanceOf(BadRequestException);
    const info = await t.mail.recipientAction(token, false);
    expect(info.done).toBe(false);
    expect(t.m.WsConsent.docs.every((c: any) => c.status === "granted")).toBe(true);
    await t.mail.recipientAction(token, true);
    expect(t.m.WsConsent.docs.every((c: any) => c.status === "withdrawn")).toBe(true);
    expect(t.m.WsEmail.docs[0].status).toBe("cancelled");
    const expired = t.mail.token({ o: t.owner, e: "jean.pierre@example.com", a: "optout" }, -1);
    await expect(t.mail.recipientAction(expired, true)).rejects.toThrow(/expired/);
  });

  it("major changes need confirmation and a reason, and are audited (append-only)", async () => {
    const t = setup();
    const first: any = await t.admin.updateConfig(t.owner, { availability: "maintenance" });
    expect(first.needsConfirmation).toBe(true);
    await expect(t.admin.updateConfig(t.owner, { availability: "maintenance", confirm: true })).rejects.toBeInstanceOf(BadRequestException);
    const ok: any = await t.admin.updateConfig(t.owner, { availability: "maintenance", confirm: true, reason: "database upgrade" });
    expect(ok.config.availability).toBe("maintenance");
    expect(t.m.WsAdminAudit.docs[0]).toMatchObject({ action: "config.update", reason: "database upgrade" });
    expect(t.m.WsAdminAudit.docs[0].before.availability).toBe("public");
    await expect(t.access.require(t.actor, t.owner, ["notes"])).rejects.toMatchObject({ response: { code: "MAINTENANCE" } });
    await expect(t.access.require(t.actor, t.owner, ["notes"], "view")).resolves.toBeUndefined();
  });

  it("feature dependencies are validated", async () => {
    const t = setup();
    await t.admin.updateConfig(t.owner, { features: { reminders: { enabled: false } }, confirm: true, reason: "x" });
    await expect(t.admin.updateConfig(t.owner, { features: { recurring_reminders: { enabled: true } } })).rejects.toThrow(/needs Automatic Reminders/);
  });

  it("operations views show metadata only — never email bodies or full addresses", async () => {
    const t = setup();
    await t.meetings.save(t.actor, t.owner, meetingBody());
    const ops: any = await t.admin.emailOps({});
    const json = JSON.stringify(ops);
    expect(ops.jobs[0].recipientDomain).toBe("…@example.com");
    expect(json).not.toContain("jean.pierre@example.com");
    expect(json).not.toContain("Hello Jean");
    expect(json).not.toContain("budget is tight");
  });

  it("system template changes never overwrite users' saved templates", async () => {
    const t = setup();
    await t.mail.saveTemplate(t.actor, t.owner, { id: "sys:thank_you_professional", mode: "default", category: "thank_you", name: "Mine", subject: "My subject", body: "<p>Mine {{contact.firstName}}</p>" });
    await t.admin.saveSystemTemplate(t.owner, "thank_you_professional", { category: "thank_you", name: "Professional thank you", subject: "New system subject", body: "<p>New</p>", reason: "refresh" });
    const mine = t.m.WsTemplate.docs.find((x: any) => x.owner);
    expect(mine.subject).toBe("My subject");
    const sys = (await t.mail.systemTemplates()).find((x) => x.key === "thank_you_professional");
    expect(sys?.subject).toBe("New system subject");
  });
});

describe("screens send what the server expects", () => {
  it("accepts the New Meeting Record form exactly as the page sends it (date + time in the meeting's time zone)", async () => {
    const t = setup();
    const d = new Date(Date.now() + 10 * 86_400_000);
    const day = d.toISOString().slice(0, 10);
    const res: any = await t.meetings.save(t.actor, t.owner, {
      idemKey: "form-1",
      draftId: null,
      form: { firstName: "Jean" },
      autoSaveContacts: true,
      consentMethod: "verbal",
      participants: [{ contactId: null, firstName: "Jean", lastName: "Pierre", email: "jean.pierre@example.com", phone: "", organization: "", title: "", language: "", consent: { thank_you: true, confirmation: true, reminders: false, follow_up: false } }],
      meeting: { date: "2026-01-05", time: "13:30", timezone: "America/New_York", durationMin: 60, method: "in_person", location: "", phoneInstructions: "", externalLink: "", reason: "project_presentation", reasonOther: "", outcome: "", outcomeOther: "", notes: "", agreements: "", decisions: "", observations: "" },
      actions: [{ key: "send_information", label: "Send information", createTask: true }],
      followUp: { answer: "yes", date: day, time: "10:00", timezone: "America/New_York", durationMin: 60, method: "fockis_meeting", purpose: "", location: "", confirmation: { send: true }, reminders: { me: [1440, 60], contact: [] }, contactLaterAt: null },
      thankYou: { send: true, when: "now", customAt: null, combine: true, copyMe: false, useContactLanguage: true },
    });
    // 13:30 in New York on Jan 5 (EST, UTC-5) = 18:30 UTC
    expect(res.meeting.startsAt).toBe("2026-01-05T18:30:00.000Z");
    expect(res.nextMeeting.joinLink).toMatch(/^https:\/\/fockis\.test\/meet\//);
    expect(t.m.WsTask.docs).toHaveLength(1);
    expect(t.m.WsContact.docs).toHaveLength(1);
    expect(t.m.WsEmail.docs).toHaveLength(1);
  });

  it('"no signature" leaves the signature block out of the email (name only)', async () => {
    const t = setup();
    await t.records.saveSignature(t.owner, null, { name: "Main", fullName: "Elince Regulus", organization: "Fockis LLC", isDefault: true });
    const withSig: any = await t.mail.preview(t.owner, { subject: "Hi", body: "<p>{{sender.signature}}</p>" });
    const without: any = await t.mail.preview(t.owner, { subject: "Hi", body: "<p>{{sender.signature}}</p>", signatureId: "none" });
    expect(withSig.html).toContain("Fockis LLC");
    expect(without.html).not.toContain("Fockis LLC");
    expect(without.html).toContain("Elince Regulus");
  });

  it("export includes every note, task, reminder and email — not just the first page", async () => {
    const t = setup();
    for (let i = 0; i < 60; i++) await t.records.createNote(t.actor, t.owner, { title: `Note ${i}`, content: "x" });
    await t.records.createTask(t.actor, t.owner, { title: "Done task", status: "completed" });
    const out: any = await t.records.exportAll(t.owner);
    expect(out.notes).toHaveLength(60);
    expect(out.tasks.map((x: any) => x.title)).toContain("Done task");
    expect(out.notes[0].owner).toBeUndefined();
    expect(Array.isArray(out.emails) && Array.isArray(out.reminders)).toBe(true);
  });
});

describe("database collection limit", () => {
  it("is reported as a clear 503 and other errors are untouched", async () => {
    const limit = new Error("cannot create a new collection -- already using 500 collections of 500");
    expect(isCollectionLimit(limit)).toBe(true);
    expect(isCollectionLimit(new Error("other"))).toBe(false);
    const i = new WsDbLimitInterceptor();
    await expect(lastValueFrom(i.intercept({} as any, { handle: () => throwError(() => limit) } as any))).rejects.toMatchObject({ status: 503, response: { code: "DATABASE_COLLECTION_LIMIT" } });
    const other = new BadRequestException("nope");
    await expect(lastValueFrom(i.intercept({} as any, { handle: () => throwError(() => other) } as any))).rejects.toBe(other);
  });
});

describe("contacts and permissions", () => {
  it("duplicate detection asks before creating; consent permissions are separate from saving", async () => {
    const t = setup();
    await t.records.createContact(t.actor, t.owner, { firstName: "Jean", email: "jean@x.com" });
    await expect(t.records.createContact(t.actor, t.owner, { firstName: "Jean P", email: "JEAN@x.com" })).rejects.toBeInstanceOf(ConflictException);
    await expect(t.records.createContact(t.actor, t.owner, { firstName: "Jean P", email: "jean@x.com", force: true })).resolves.toBeTruthy();
    expect(await t.records.hasConsent(t.owner, "jean@x.com", "thank_you")).toBe(false);
  });

  it("personal reminders cannot be sent to other people", async () => {
    const t = setup();
    await expect(t.mail.queue(t.actor, t.owner, { category: "personal_reminder", to: "someone@x.com", subject: "s", html: "h", text: "t", sendAt: new Date(), idemKey: "pr1" })).rejects.toBeInstanceOf(ForbiddenException);
  });
});

/* ======================================================================== */
/* Public URL, participant capacity and time zones (Personal Workspace side) */

import { registerPlanCapacityResolver } from "../meetings/meeting-capacity";

describe("follow-up meeting capacity, public links and time zones", () => {
  afterEach(() => {
    registerPlanCapacityResolver(null);
    delete process.env.MEETING_MAX_PARTICIPANTS;
  });

  const online = (cap: unknown, extra: any = {}) =>
    meetingBody({ thankYou: { send: true, when: "now", combine: true }, followUp: { answer: "yes", startsAt: future(72), durationMin: 60, timezone: "America/New_York", method: "fockis_meeting", maxParticipants: cap, confirmation: { send: true }, reminders: { me: [60] } }, ...extra });

  it.each([2, 5, 10, 25, 50, 100, 250])("creates the follow-up Fockis Meeting with exactly %i participants", async (cap) => {
    const t = setup();
    t.access.onModuleInit();
    await t.meetings.save(t.actor, t.owner, online(cap));
    expect(t.fockis.create).toHaveBeenCalledTimes(1);
    expect(t.fockisCalls[0].dto.maxParticipants).toBe(cap);
  });

  it("accepts a numeric string from a form and saves it as a number", async () => {
    const t = setup();
    await t.meetings.save(t.actor, t.owner, online("12"));
    expect(t.fockisCalls[0].dto.maxParticipants).toBe(12);
  });

  it.each([[1], [0], [-3], [2.5], ["abc"], [true], [100000]])("rejects capacity %p before saving anything", async (cap) => {
    const t = setup();
    await expect(t.meetings.save(t.actor, t.owner, online(cap))).rejects.toBeInstanceOf(BadRequestException);
    expect(t.m.WsMeeting.docs).toHaveLength(0);
    expect(t.fockis.create).not.toHaveBeenCalled();
  });

  it("enforces the plan limit from the Admin Center with a clear message — no silent change", async () => {
    const t = setup();
    t.access.onModuleInit();
    await t.cfg({ defaultLimits: { meeting_participants: 25 } });
    let err: any;
    try {
      await t.meetings.save(t.actor, t.owner, online(50));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toBe("Your current subscription allows up to 25 participants per meeting. Please select a smaller capacity or upgrade your plan.");
    expect(t.m.WsMeeting.docs).toHaveLength(0);
    await t.meetings.save(t.actor, t.owner, online(25));
    expect(t.fockisCalls[0].dto.maxParticipants).toBe(25);
  });

  it("a per-user override in the Admin Center raises the plan limit for that person only", async () => {
    const t = setup();
    t.access.onModuleInit();
    await t.cfg({ defaultLimits: { meeting_participants: 10 } });
    await t.m.WsUserAccess.create({ userId: new Types.ObjectId(t.owner), status: "none", limits: { meeting_participants: 100 } });
    t.access.invalidate();
    await t.meetings.save(t.actor, t.owner, online(80));
    expect(t.fockisCalls[0].dto.maxParticipants).toBe(80);
  });

  it("no follow-up: no Fockis Meeting, notes and contact still saved", async () => {
    const t = setup();
    const res: any = await t.meetings.save(t.actor, t.owner, meetingBody({ followUp: { answer: "no", maxParticipants: 30 } }));
    expect(t.fockis.create).not.toHaveBeenCalled();
    expect(res.meeting.notes).toContain("budget");
    expect(t.m.WsContact.docs).toHaveLength(1);
  });

  it("a repeated save (double click / retry) creates one follow-up meeting only", async () => {
    const t = setup();
    const body = online(10);
    await t.meetings.save(t.actor, t.owner, body);
    await t.meetings.save(t.actor, t.owner, body);
    expect(t.fockis.create).toHaveBeenCalledTimes(1);
    expect(t.m.WsMeeting.docs).toHaveLength(2); // the record + its follow-up appointment
  });

  it("the thank-you email names the person and carries the public meeting link", async () => {
    const t = setup();
    const res: any = await t.meetings.save(t.actor, t.owner, online(10));
    expect(res.nextMeeting.joinLink).toMatch(/^https:\/\/fockis\.test\/meet\/tok/);
    const email = t.m.WsEmail.docs.find((e: any) => e.to === "jean.pierre@example.com");
    expect(email.html).toContain("Jean");
    expect(email.html).toContain(res.nextMeeting.joinLink);
    expect(email.html).not.toMatch(/undefined|\{\{/);
  });

  it("in production, links use https://fockis.com even when FRONTEND_URL points at Vercel", async () => {
    const env = { ...process.env };
    try {
      (process.env as any).NODE_ENV = "production";
      process.env.FRONTEND_URL = "https://fockis.vercel.app";
      const t = setup();
      const res: any = await t.meetings.save(t.actor, t.owner, online(10));
      expect(res.nextMeeting.joinLink).toMatch(/^https:\/\/fockis\.com\/meet\/tok/);
    } finally {
      process.env = env;
    }
  });

  it("older records saved with a Vercel link are shown with the public domain (path and token kept)", async () => {
    const t = setup();
    const res: any = await t.meetings.save(t.actor, t.owner, online(10));
    const appt = t.m.WsMeeting.docs.find((d: any) => d.kind === "appointment");
    appt.joinLink = "https://fockis.vercel.app/meet/Tva7aR17ER9lmcYa1uhTNI-z?x=1";
    const d: any = await t.meetings.detail(t.owner, res.meeting.id);
    expect(d.nextMeeting.joinLink).toBe("https://fockis.test/meet/Tva7aR17ER9lmcYa1uhTNI-z?x=1");
  });

  it("pending emails written with an old Vercel link are corrected when sent; external links are untouched", async () => {
    const t = setup();
    await t.meetings.save(t.actor, t.owner, meetingBody());
    const e = t.m.WsEmail.docs[0];
    e.html = '<a href="https://fockis.vercel.app/meet/abc?p=1">Join</a> <a href="https://example.org/page">Site</a> <img src="https://fockis.onrender.com/uploads/x.png">';
    e.text = "Join: https://fockis.vercel.app/meet/abc?p=1";
    e.status = "scheduled";
    e.sendAt = new Date(Date.now() - 1000);
    await t.jobs.processEmails();
    const sentMsg = t.sent.find((s: any) => String(s.html).includes("/meet/abc"));
    expect(sentMsg.html).toContain('href="https://fockis.test/meet/abc?p=1"');
    expect(sentMsg.html).toContain("https://example.org/page");
    expect(sentMsg.html).toContain("https://fockis.onrender.com/uploads/x.png");
    expect(sentMsg.text).toBe("Join: https://fockis.test/meet/abc?p=1");
  });

  it("time zone: no saved preference → empty (the app uses the device zone, not UTC); a chosen zone is returned", async () => {
    const t = setup();
    expect((await t.records.me(t.owner)).timezone).toBe("");
    await t.records.savePrefs(t.owner, { timezone: "America/Port-au-Prince" });
    expect((await t.records.me(t.owner)).timezone).toBe("America/Port-au-Prince");
  });

  it("time zone: 7:00 PM in Ohio is stored as 00:00 UTC next day and is a valid future follow-up", async () => {
    const t = setup();
    const d = new Date(Date.now() + 5 * 864e5);
    const ymd = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    const res: any = await t.meetings.save(t.actor, t.owner, meetingBody({ followUp: { answer: "yes", date: ymd, time: "19:00", timezone: "America/New_York", method: "phone" } }));
    const local = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", hour12: false }).format(new Date(res.nextMeeting.startsAt));
    expect(local).toBe("19:00");
    expect(res.nextMeeting.timezone).toBe("America/New_York");
  });

  it("past meeting records are allowed; only a new follow-up must be in the future", async () => {
    const t = setup();
    await expect(t.meetings.save(t.actor, t.owner, meetingBody({ meeting: { ...meetingBody().meeting, startsAt: past(24 * 30) } }))).resolves.toBeTruthy();
    await expect(t.meetings.save(t.actor, t.owner, meetingBody({ followUp: { answer: "yes", startsAt: past(1), method: "phone" } }))).rejects.toBeInstanceOf(BadRequestException);
  });
});
