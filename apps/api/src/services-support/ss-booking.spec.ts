jest.mock("../notifications/notifications.service", () => ({ NotificationsService: class {} }));
jest.mock("../events/registrations/registration-mailer", () => ({ RegistrationMailer: class {} }));
jest.mock("../uploads/cloud-storage.service", () => ({ CloudStorageService: class {} }));
jest.mock("../support/services/support-attachments.service", () => ({ SupportAttachmentsService: class {} }));

import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { Types } from "mongoose";

import { fakeModel } from "../org/invitations/invitations.fake";
import { DEFAULT_SETTINGS, addDays, cleanSettings, daySlots, indicator, localYmd, refusal, zonedLocalToUtc, type AvailSettings } from "./ss-availability";
import { SsAdminService } from "./ss-admin.service";
import { SsBookingService } from "./ss-booking.service";
import { SsCasesService } from "./ss-cases.service";
import { SsPublicService } from "./ss-public.service";
import { CONSENT_TEXT, CONSENT_VERSION } from "./ss.constants";
import { SS_MODELS } from "./ss.schemas";
import { SsStore } from "./ss.store";

const TZ = "America/New_York";
const OK = { accuracy: true, processing: true, contact: true, terms: true };
const SUPER = new Types.ObjectId().toHexString();
const STAFF = new Types.ObjectId().toHexString();
const superAdmin = { id: SUPER, role: "super_admin", isSuperAdmin: true, permissions: [] };
/** Support agent: views and coordinates appointments, but cannot change availability. */
const agent = { id: STAFF, role: "admin", permissions: ["services_support.view", "services_support.manage", "services_support.appointments.manage"] };
const rows = (m: unknown): any[] => (m as { rows: any[] }).rows;
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, periods: [{ open: "09:00", close: "12:00" }] }));

async function setup(over: Record<string, any> = {}) {
  const models: Record<string, any> = {
    User: fakeModel(),
    HelpArticle: fakeModel([["slug"]]),
    AdminRole: fakeModel(),
    AuditLog: fakeModel(),
    [SS_MODELS.availability]: fakeModel(),
    [SS_MODELS.availabilityDay]: fakeModel([["date"]]),
    [SS_MODELS.booking]: fakeModel([["holdHash"]]),
    [SS_MODELS.slotCounter]: fakeModel(),
  };
  models.User.rows.push({ _id: new Types.ObjectId(SUPER), firstName: "Super", lastName: "Admin", role: "super_admin", isSuperAdmin: true, isActive: true }, { _id: new Types.ObjectId(STAFF), firstName: "Rose", lastName: "Agent", role: "admin", isActive: true });
  const notified: any[] = [];
  const mails: any[] = [];
  const store = new SsStore(
    fakeModel([["reference"], ["dedupeKey"]]),
    fakeModel(),
    fakeModel([["slug"]]),
    fakeModel([["_id"]]),
    fakeModel([["version"]]),
    fakeModel([["_id"]]),
    fakeModel([["dedupeKey"]]),
    fakeModel(),
    { models } as any,
    { create: async (n: any) => notified.push(n) } as any,
    { send: async (m: any) => (mails.push(m), true) } as any,
  );
  const files = { upload: async () => ({ key: "k", name: "f", mimeType: "image/png", size: 1 }), link: async () => ({ url: "https://signed" }) };
  const cases = new SsCasesService(store, {} as any, files as any);
  const booking = new SsBookingService(store);
  const pub = new SsPublicService(store, cases, booking);
  const admin = new SsAdminService(store, cases);
  await store.seed();
  await booking.saveSettings(superAdmin, { enabled: true, timeZone: TZ, weekly: ALL_DAYS, slotMinutes: 60, bufferMinutes: 0, capacity: 1, minNoticeMinutes: 0, maxAdvanceDays: 60, methods: ["phone", "video", "in_person"], ...over });
  return { store, booking, pub, admin, cases, models, notified, mails };
}

const day = (n: number) => localYmd(new Date(Date.now() + n * 86400000), TZ);
const consultation = (holdToken: string, over: Record<string, any> = {}) => ({ firstName: "Ana", lastName: "Louis", email: "ana@example.org", description: "Help with our church website", holdToken, consents: OK, ...over });

/* ================================================================== rules */

describe("availability rules (no database)", () => {
  const s: AvailSettings = cleanSettings({ enabled: true, timeZone: TZ, weekly: [{ day: 4, periods: [{ open: "09:00", close: "12:00" }, { open: "13:00", close: "15:00" }] }], slotMinutes: 45, bufferMinutes: 15, minNoticeMinutes: 0 }, DEFAULT_SETTINGS);
  const none = { slot: new Map(), day: new Map() };

  it("builds slots from several working periods, a lunch break and the buffer", () => {
    expect(daySlots(s, undefined, "2026-12-10").map((x) => x.time)).toEqual(["09:00", "10:00", "11:00", "13:00", "14:00"]);
    expect(daySlots(s, undefined, "2026-12-11")).toEqual([]);
  });

  it("keeps local times across daylight saving changes", () => {
    expect(zonedLocalToUtc("2026-10-31", "10:00", TZ).toISOString()).toBe("2026-10-31T14:00:00.000Z");
    expect(zonedLocalToUtc("2026-11-02", "10:00", TZ).toISOString()).toBe("2026-11-02T15:00:00.000Z");
  });

  it("refuses past, too-far, deactivated, blocked and full slots", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    expect(refusal(s, undefined, "2026-12-10", "10:00", now, none)).toBeNull();
    expect(refusal(s, undefined, "2026-11-26", "10:00", now, none)).toBe("past");
    expect(refusal({ ...s, maxAdvanceDays: 5 }, undefined, "2026-12-10", "10:00", now, none)).toBe("too_far");
    expect(refusal(s, { date: "2026-12-10", state: "closed", custom: false, periods: [], blocked: [], disabledSlots: [], capacity: null }, "2026-12-10", "10:00", now, none)).toBe("day_closed");
    expect(refusal(s, { date: "2026-12-10", state: "", custom: false, periods: [], blocked: [{ open: "10:00", close: "11:00" }], disabledSlots: [], capacity: null }, "2026-12-10", "10:00", now, none)).toBe("no_slot");
    expect(refusal(s, undefined, "2026-12-10", "10:30", now, none)).toBe("no_slot");
    expect(refusal(s, undefined, "2026-12-10", "10:00", now, { slot: new Map([["2026-12-10T10:00", 1]]), day: new Map() })).toBe("full");
  });

  it("manual mode: only activated dates can be booked", () => {
    const m = { ...s, mode: "manual" as const };
    const now = new Date("2026-12-01T12:00:00Z");
    expect(refusal(m, undefined, "2026-12-10", "10:00", now, none)).toBe("day_closed");
    expect(refusal(m, { date: "2026-12-10", state: "open", custom: false, periods: [], blocked: [], disabledSlots: [], capacity: null }, "2026-12-10", "10:00", now, none)).toBeNull();
  });

  it("indicator: available now, closes soon, opens soon, closure", () => {
    const days = new Map();
    const at = (iso: string) => indicator(s, days, new Date(iso), none, null).state;
    expect(at("2026-12-10T15:00:00Z")).toBe("available_now"); // 10:00 local
    expect(at("2026-12-10T16:30:00Z")).toBe("closes_soon"); // 11:30 local
    expect(at("2026-12-10T17:15:00Z")).toBe("opens_soon"); // 12:15 local, lunch
    expect(indicator({ ...s, closure: { mode: "vacation", message: "Back soon", reopenAt: null } }, days, new Date("2026-12-10T15:00:00Z"), none, null)).toMatchObject({ state: "temporarily_unavailable", message: "Back soon" });
  });
});

/* ============================================================== bookings */

describe("appointments", () => {
  it("a guest books a consultation: the hold becomes a pending appointment and the consent wording is stored", async () => {
    const t = await setup();
    const h = await t.booking.hold({ date: day(3), time: "10:00", method: "video" }, "10.0.0.1", null);
    const r: any = await t.pub.submit("consultation", consultation(h.holdToken), [], { userId: null });
    expect(r.appointment).toMatchObject({ date: day(3), time: "10:00", status: "pending", methodLabel: "Fockis video meeting" });
    const c = rows(t.store.cases)[0];
    expect(c.source).toBe("public_website");
    expect(c.consent.version).toBe(CONSENT_VERSION);
    expect(c.consent.method).toBe("online_form");
    expect(c.consent.items).toEqual([
      { key: "accuracy", text: CONSENT_TEXT.accuracy, accepted: true },
      { key: "processing", text: CONSENT_TEXT.processing, accepted: true },
      { key: "contact", text: CONSENT_TEXT.contact, accepted: true },
      { key: "terms", text: CONSENT_TEXT.terms, accepted: true },
    ]);
    expect(c.consent.marketing).toBe(false);
    expect(String(c.bookingId)).toBe(r.appointment.id);
    expect(c.consultation).toMatchObject({ preferredDate: day(3), preferredTime: "10:00", method: "fockis_meeting" });
    // Pending: nothing claims it is confirmed.
    expect(t.mails.some((m) => /confirmed/i.test(m.subject))).toBe(false);
  });

  it("requires the four consent boxes, and a chosen time once online booking is on", async () => {
    const t = await setup();
    const h = await t.booking.hold({ date: day(3), time: "10:00", method: "phone" }, "10.0.0.1", null);
    await expect(t.pub.submit("consultation", consultation(h.holdToken, { consents: { ...OK, terms: false } }), [], { userId: null })).rejects.toBeInstanceOf(BadRequestException);
    await expect(t.pub.submit("consultation", consultation("", {}), [], { userId: null })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("two customers cannot reserve the same single-capacity time, even at the same moment", async () => {
    const t = await setup();
    const results = await Promise.allSettled([
      t.booking.hold({ date: day(4), time: "09:00", method: "phone" }, "10.0.0.1", null),
      t.booking.hold({ date: day(4), time: "09:00", method: "phone" }, "10.0.0.2", null),
    ]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect((results.find((x) => x.status === "rejected") as PromiseRejectedResult).reason).toBeInstanceOf(ConflictException);
    const slots = await t.booking.slots(day(4));
    expect(slots.items.find((x) => x.time === "09:00")!.available).toBe(false);
    expect(slots.items.find((x) => x.time === "10:00")!.available).toBe(true);
  });

  it("expired holds are released", async () => {
    const t = await setup({ holdMinutes: 10 });
    const now = new Date();
    await t.booking.hold({ date: day(5), time: "11:00", method: "phone" }, "10.0.0.1", null, now);
    await expect(t.booking.hold({ date: day(5), time: "11:00", method: "phone" }, "10.0.0.2", null, now)).rejects.toBeInstanceOf(ConflictException);
    const later = new Date(now.getTime() + 11 * 60000);
    expect(await t.booking.releaseExpired(later)).toBe(1);
    await expect(t.booking.hold({ date: day(5), time: "11:00", method: "phone" }, "10.0.0.2", null, later)).resolves.toMatchObject({ time: "11:00" });
  });

  it("deactivating a date asks about existing appointments, never cancels them silently, and reactivation restores it", async () => {
    const t = await setup();
    const d = day(6);
    const h = await t.booking.hold({ date: d, time: "10:00", method: "phone" }, "10.0.0.1", null);
    await t.pub.submit("consultation", consultation(h.holdToken), [], { userId: null });
    const bookingId = String(rows(t.booking.bookings)[0]._id);

    const ask: any = await t.booking.changeDays(superAdmin, { dates: [d], action: "deactivate" });
    expect(ask).toMatchObject({ applied: false, needsDecision: true });
    expect(ask.affected.map((x: any) => x.id)).toEqual([bookingId]);
    expect((await t.booking.calendar(d.slice(0, 7))).days.find((x: any) => x.date === d)!.state).toBe("available");

    const kept: any = await t.booking.changeDays(superAdmin, { dates: [d], action: "deactivate", onExisting: "keep" });
    expect(kept).toMatchObject({ applied: true, affected: 1, onExisting: "keep" });
    expect(rows(t.booking.bookings)[0].status).toBe("pending");
    // Immediately unavailable for new public bookings.
    expect((await t.booking.calendar(d.slice(0, 7))).days.find((x: any) => x.date === d)!.state).toBe("unavailable");
    await expect(t.booking.hold({ date: d, time: "11:00", method: "phone" }, "10.0.0.3", null)).rejects.toBeInstanceOf(ConflictException);

    await t.booking.changeDays(superAdmin, { dates: [d], action: "activate" });
    await expect(t.booking.hold({ date: d, time: "11:00", method: "phone" }, "10.0.0.3", null)).resolves.toMatchObject({ date: d, time: "11:00" });
  });

  it("cancelling affected appointments frees the time and tells the customer", async () => {
    const t = await setup();
    const d = day(7);
    const h = await t.booking.hold({ date: d, time: "09:00", method: "phone" }, "10.0.0.1", null);
    await t.pub.submit("consultation", consultation(h.holdToken), [], { userId: null });
    await t.booking.changeDays(superAdmin, { from: d, to: addDays(d, 2), action: "deactivate", onExisting: "cancel", reason: "Team training day" });
    expect(rows(t.booking.bookings)[0]).toMatchObject({ status: "cancelled", cancelReason: "Team training day", counted: false });
    expect(t.mails.some((m) => m.subject.startsWith("Appointment cancelled") && m.text.includes("Team training day"))).toBe(true);
    expect(rows(t.models[SS_MODELS.slotCounter]).find((x) => x._id === `${d}T09:00`).count).toBe(0);
  });

  it("re-checks a held time right before saving (date deactivated meanwhile)", async () => {
    const t = await setup();
    const d = day(8);
    const h = await t.booking.hold({ date: d, time: "10:00", method: "phone" }, "10.0.0.1", null);
    await t.booking.changeDays(superAdmin, { dates: [d], action: "deactivate" });
    await expect(t.pub.submit("consultation", consultation(h.holdToken), [], { userId: null })).rejects.toBeInstanceOf(ConflictException);
    expect(rows(t.store.cases)).toHaveLength(0);
    expect(rows(t.booking.bookings)[0].status).toBe("expired");
  });

  it("staff confirm and reschedule; the customer is told and the old time is freed", async () => {
    const t = await setup();
    const d = day(9);
    const h = await t.booking.hold({ date: d, time: "09:00", method: "in_person" }, "10.0.0.1", null);
    await t.pub.submit("consultation", consultation(h.holdToken), [], { userId: null });
    const id = String(rows(t.booking.bookings)[0]._id);
    await t.booking.action(agent, id, "confirm", {});
    expect(t.mails.some((m) => m.subject.startsWith("Appointment confirmed"))).toBe(true);
    expect(rows(t.store.cases)[0].consultation.startsAt).toBeInstanceOf(Date);
    expect(rows(t.store.cases)[0].status).toBe("confirmed");
    const moved: any = await t.booking.action(agent, id, "reschedule", { date: d, time: "11:00" });
    expect(moved).toMatchObject({ time: "11:00", status: "confirmed" });
    expect((await t.booking.slots(d)).items.find((x) => x.time === "09:00")!.available).toBe(true);
    expect(t.mails.some((m) => m.subject.startsWith("Appointment changed"))).toBe(true);
  });

  it("customers cancel or reschedule their own appointment within the policy, via their secure link", async () => {
    const t = await setup({ cancelHours: 24, rescheduleHours: 24 });
    const h = await t.booking.hold({ date: day(10), time: "10:00", method: "phone" }, "10.0.0.1", null);
    const r: any = await t.pub.submit("consultation", consultation(h.holdToken), [], { userId: null });
    const v: any = await t.pub.trackedAction(r.trackToken, "reschedule_appointment", { date: day(10), time: "11:00" });
    expect(v.appointment).toMatchObject({ time: "11:00", status: "pending", canCancel: true });
    const c: any = await t.pub.trackedAction(r.trackToken, "cancel_appointment", { reason: "Plans changed" });
    expect(c.appointment.status).toBe("cancelled");
    // A reference number alone gives nothing.
    await expect(t.pub.trackedAction("not-a-token", "cancel_appointment", {})).rejects.toBeTruthy();
  });

  it("refuses customer changes inside the policy window", async () => {
    const t = await setup({ cancelHours: 72, rescheduleHours: 72 });
    const h = await t.booking.hold({ date: day(1), time: "11:00", method: "phone" }, "10.0.0.1", null);
    const r: any = await t.pub.submit("consultation", consultation(h.holdToken), [], { userId: null });
    await expect(t.pub.trackedAction(r.trackToken, "cancel_appointment", {})).rejects.toBeInstanceOf(BadRequestException);
  });

  it("closures pause new bookings without touching existing appointments", async () => {
    const t = await setup();
    const h = await t.booking.hold({ date: day(11), time: "10:00", method: "phone" }, "10.0.0.1", null);
    await t.pub.submit("consultation", consultation(h.holdToken), [], { userId: null });
    await t.booking.setClosure(superAdmin, { mode: "vacation", message: "Back on Monday" });
    expect(await t.booking.publicStatus()).toMatchObject({ state: "temporarily_unavailable", message: "Back on Monday", next: null });
    await expect(t.booking.hold({ date: day(11), time: "11:00", method: "phone" }, "10.0.0.2", null)).rejects.toBeInstanceOf(ConflictException);
    expect(rows(t.booking.bookings)[0].status).toBe("pending");
    await t.booking.setClosure(superAdmin, { mode: "" });
    await expect(t.booking.hold({ date: day(11), time: "11:00", method: "phone" }, "10.0.0.2", null)).resolves.toBeTruthy();
  });

  it("only permitted staff change availability; only the Super Admin switches the mode", async () => {
    const t = await setup();
    await expect(t.booking.changeDays(agent, { dates: [day(3)], action: "deactivate" })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.booking.saveSettings(agent, { slotMinutes: 30 })).rejects.toBeInstanceOf(ForbiddenException);
    const manager = { ...agent, permissions: [...agent.permissions, "services_support.availability.manage"] };
    await expect(t.booking.saveSettings(manager, { mode: "manual" })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.booking.saveSettings(manager, { slotMinutes: 30 })).resolves.toBeTruthy();
    await expect(t.booking.adminMonth({ id: "x", role: "user", permissions: [] }, day(3).slice(0, 7))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("manual mode: dates are closed until activated; a date range can be activated at once", async () => {
    const t = await setup();
    await t.booking.saveSettings(superAdmin, { mode: "manual" });
    await expect(t.booking.hold({ date: day(12), time: "10:00", method: "phone" }, "10.0.0.1", null)).rejects.toBeInstanceOf(ConflictException);
    await t.booking.changeDays(superAdmin, { from: day(12), to: day(14), action: "activate" });
    await expect(t.booking.hold({ date: day(13), time: "10:00", method: "phone" }, "10.0.0.1", null)).resolves.toBeTruthy();
  });

  it("custom hours, blocked hours and disabled slots change what can be booked", async () => {
    const t = await setup();
    const d = day(15);
    await t.booking.changeDays(superAdmin, { dates: [d], action: "custom", periods: [{ open: "14:00", close: "16:00" }] });
    expect((await t.booking.slots(d)).items.map((x) => x.time)).toEqual(["14:00", "15:00"]);
    await t.booking.changeDays(superAdmin, { dates: [d], action: "disable_slots", times: ["14:00"] });
    expect((await t.booking.slots(d)).items.map((x) => x.time)).toEqual(["15:00"]);
    await t.booking.changeDays(superAdmin, { dates: [d], action: "restore" });
    expect((await t.booking.slots(d)).items.map((x) => x.time)).toEqual(["09:00", "10:00", "11:00"]);
    await t.booking.changeDays(superAdmin, { dates: [d], action: "block", open: "10:00", close: "11:00" });
    expect((await t.booking.slots(d)).items.map((x) => x.time)).toEqual(["09:00", "11:00"]);
  });

  it("copies one week's date changes to another week", async () => {
    const t = await setup();
    const src = day(14);
    await t.booking.changeDays(superAdmin, { dates: [src], action: "deactivate" });
    await t.booking.copyWeek(superAdmin, { from: src, to: [addDays(src, 7)] });
    expect(rows(t.models[SS_MODELS.availabilityDay]).find((x) => x.date === addDays(src, 7)).state).toBe("closed");
  });

  it("sends each reminder once", async () => {
    const t = await setup({ reminders: [1440, 60] });
    const h = await t.booking.hold({ date: day(2), time: "10:00", method: "phone" }, "10.0.0.1", null);
    await t.pub.submit("consultation", consultation(h.holdToken), [], { userId: null });
    const b = rows(t.booking.bookings)[0];
    await t.booking.action(superAdmin, String(b._id), "confirm", {});
    const before = new Date(new Date(b.startsAt).getTime() - 23 * 3600000);
    expect(await t.booking.reminders(before)).toBe(1);
    expect(await t.booking.reminders(before)).toBe(0);
    expect(await t.booking.reminders(new Date(new Date(b.startsAt).getTime() - 30 * 60000))).toBe(1);
    expect(t.mails.filter((m) => m.subject.startsWith("Appointment reminder"))).toHaveLength(2);
  });

  it("with online booking on, the old manual time field cannot bypass availability", async () => {
    const t = await setup();
    const h = await t.booking.hold({ date: day(4), time: "10:00", method: "phone" }, "10.0.0.1", null);
    const r: any = await t.pub.submit("consultation", consultation(h.holdToken), [], { userId: null });
    await expect(t.admin.update(agent as any, r.id, { assignedTo: STAFF, consultation: { startsAt: new Date(Date.now() + 86400000).toISOString() } })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("staff schedule an appointment for a phone request with the same rules", async () => {
    const t = await setup();
    const r = await t.admin.create(agent as any, "service_request", { firstName: "Paul", phone: "+509 3000 0000", email: "paul@example.org", serviceIds: [String(rows(t.store.services)[0]._id)], description: "Called about an online store.", source: "telephone", consent: true }, []);
    const a: any = await t.booking.bookForCase(agent, r.id, { date: day(5), time: "09:00", method: "phone" });
    expect(a).toMatchObject({ status: "confirmed", reference: r.reference });
    expect(rows(t.store.cases)[0].source).toBe("telephone");
    await expect(t.booking.bookForCase(agent, r.id, { date: day(5), time: "09:00", method: "phone" })).rejects.toBeInstanceOf(BadRequestException);
    const detail: any = await t.admin.get(agent as any, r.id);
    expect(detail.appointment).toMatchObject({ date: day(5), time: "09:00", status: "confirmed" });
    const ov: any = await t.admin.overview(agent as any, {});
    expect(ov.stats.upcomingAppointments).toBe(1);
  });
});
