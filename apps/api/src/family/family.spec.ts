jest.mock("../notifications/notifications.service", () => ({ NotificationsService: class {} }));
jest.mock("../auth/auth.service", () => ({ AuthService: class {} }));
jest.mock("../admin/security/platform-security/account-security.service", () => ({ AccountSecurityService: class {} }));

import { ForbiddenException } from "@nestjs/common";
import { PATH_METADATA } from "@nestjs/common/constants";
import { Types } from "mongoose";
import { lastValueFrom, of } from "rxjs";

import { fakeModel } from "../org/invitations/invitations.fake";
import { FamilyAccessInterceptor } from "./family-access.interceptor";
import { cleanRestrictions, effectiveAccess, featureForPath, featureForWebPath, hashToken, parseIdentifier } from "./family.rules";
import { FamilyService } from "./family.service";

const id = () => new Types.ObjectId().toHexString();
const PARENT = id();
const OTHER_ADULT = id();
const TEEN = id();
const TEEN2 = id();
const KID = id();
const NO_DOB = id();

const ymd = (yearsAgo: number, monthsExtra = 0) => {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - yearsAgo);
  d.setUTCMonth(d.getUTCMonth() - monthsExtra);
  return d.toISOString().slice(0, 10);
};

function model() {
  const m = fakeModel();
  const count = m.countDocuments;
  m.countDocuments = (f: any) => {
    const p = count(f);
    return { exec: () => p, then: (a: any, b: any) => p.then(a, b) };
  };
  return m;
}

function setup() {
  const User = model();
  User.rows.push(
    { _id: new Types.ObjectId(PARENT), firstName: "Marie", lastName: "Joseph", username: "marie", email: "marie@example.org", birthDate: ymd(40), countryCode: "HT" },
    { _id: new Types.ObjectId(OTHER_ADULT), firstName: "Paul", username: "paul", email: "paul@example.org", birthDate: ymd(35), countryCode: "US" },
    { _id: new Types.ObjectId(TEEN), firstName: "Tina", username: "tina", email: "tina@example.org", birthDate: ymd(15), countryCode: "US" },
    { _id: new Types.ObjectId(TEEN2), firstName: "Leo", username: "leo", email: "leo@example.org", birthDate: ymd(14), countryCode: "US" },
    { _id: new Types.ObjectId(KID), firstName: "Kid", username: "kid", email: "kid@example.org", birthDate: ymd(11), countryCode: "US" },
    { _id: new Types.ObjectId(NO_DOB), firstName: "Old", username: "old", email: "old@example.org", birthDate: "" },
  );
  const guardians = model();
  const links = model();
  const requests = model();
  const notes: any[] = [];
  const mails: any[] = [];
  const connection: any = { models: { User, AuditLog: model() } };
  const accounts: any = {
    assertReauthenticated: (req: any) => {
      if (!req?.reauth) throw new ForbiddenException({ code: "REAUTH_REQUIRED" });
    },
  };
  const svc = new FamilyService(connection, guardians as any, links as any, requests as any, { create: async (d: any) => notes.push(d) } as any, accounts, { sendEmail: async (m: any) => mails.push(m) } as any);
  return { svc, User, guardians, links, requests, notes, mails, connection };
}

const REAUTH = { reauth: true };

async function guardianWithTeen() {
  const t = setup();
  await t.svc.activate(PARENT, REAUTH, true);
  await t.svc.invite(PARENT, REAUTH, { mode: "existing", identifier: "tina@example.org", relationship: "parent" });
  const token = t.mails[0].text.match(/token=([A-Za-z0-9_-]+)/)[1];
  await t.svc.respondAsTeen(TEEN, { token, accept: true, confirm: true });
  const linkId = String(t.links.rows[0]._id);
  return { ...t, linkId, token };
}

describe("family rules", () => {
  it("maps API controllers to features, longest prefix first", () => {
    expect(featureForPath("messages/conversations")).toBe("messages");
    expect(featureForPath("organizations/:organizationId/live")).toBe("live");
    expect(featureForPath("organizations/:organizationId/members")).toBe("organizations");
    expect(featureForPath("fockis-shop/cart")).toBe("marketplace");
  });

  it("never maps safety, support, account, policy or family routes", () => {
    for (const p of ["auth", "auth/social", "users", "support", "services-support", "reports", "policies", "policy-center", "family", "notifications", "age-assurance"]) expect(featureForPath(p)).toBeNull();
  });

  it("maps web paths, with exact match for the home feed", () => {
    expect(featureForWebPath("/")).toBe("feed");
    expect(featureForWebPath("/messages/123")).toBe("messages");
    expect(featureForWebPath("/settings/family")).toBeNull();
    expect(featureForWebPath("/help")).toBeNull();
  });

  it("most restrictive guardian wins; a temporary grant lifts it until it ends", () => {
    const now = new Date();
    const later = new Date(now.getTime() + 3_600_000);
    const earlier = new Date(now.getTime() - 1000);
    const a = effectiveAccess(
      [
        { status: "active", restrictions: { messages: "requires_approval", live: "restricted" }, grants: [{ feature: "messages", until: later }] },
        { status: "active", restrictions: { live: "requires_approval", events: "restricted" }, grants: [{ feature: "events", until: earlier }] },
        { status: "suspended", restrictions: { feed: "restricted" } },
      ],
      now,
    );
    expect(a.messages).toBe("temporarily_allowed");
    expect(a.live).toBe("restricted");
    expect(a.events).toBe("restricted");
    expect(a.feed).toBe("allowed");
  });

  it("cleans unknown restriction values to allowed", () => {
    expect(cleanRestrictions({ messages: "off", live: "restricted" }).messages).toBe("allowed");
    expect(cleanRestrictions({ live: "restricted" }).live).toBe("restricted");
  });

  it("parses email or username identifiers", () => {
    expect(parseIdentifier("Tina@Example.org")).toEqual({ kind: "email", value: "tina@example.org" });
    expect(parseIdentifier("@tina")).toEqual({ kind: "username", value: "tina" });
    expect(parseIdentifier("no spaces allowed")).toBeNull();
  });
});

describe("family service", () => {
  it("turning on Family Management needs an adult, a fresh password check and a declaration", async () => {
    const t = setup();
    await expect(t.svc.activate(TEEN, REAUTH, true)).rejects.toThrow(ForbiddenException);
    await expect(t.svc.activate(NO_DOB, REAUTH, true)).rejects.toThrow(ForbiddenException);
    await expect(t.svc.activate(PARENT, {}, true)).rejects.toThrow(ForbiddenException);
    await expect(t.svc.activate(PARENT, REAUTH, false)).rejects.toThrow("Confirm");
    const me: any = await t.svc.activate(PARENT, REAUTH, true);
    expect(me.role).toBe("guardian");
    expect(me.counts).toEqual({ supervised: 0, pendingInvitations: 0, pendingApprovals: 0, alerts: 0, incoming: 0 });
  });

  it("an adult without Family Management sees the setup state, not guardian data", async () => {
    const t = setup();
    const me: any = await t.svc.me(PARENT);
    expect(me.role).toBe("adult");
    expect(me.guardian).toBeNull();
    await expect(t.svc.overview(PARENT)).rejects.toThrow(ForbiddenException);
  });

  it("invitations answer the same whether or not an eligible teen exists, and only email the account's own address", async () => {
    const t = setup();
    await t.svc.activate(PARENT, REAUTH, true);
    const a = await t.svc.invite(PARENT, REAUTH, { mode: "existing", identifier: "tina@example.org", relationship: "parent" });
    const b = await t.svc.invite(PARENT, REAUTH, { mode: "existing", identifier: "nobody@example.org", relationship: "parent" });
    const c = await t.svc.invite(PARENT, REAUTH, { mode: "existing", identifier: "paul", relationship: "parent" });
    expect(a).toEqual(b);
    expect(b).toEqual(c);
    expect(t.mails.map((m) => m.to)).toEqual(["tina@example.org"]);
    // The stored record holds a hash, never the token.
    const token = t.mails[0].text.match(/token=([A-Za-z0-9_-]+)/)[1];
    expect(t.links.rows[0].invite.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(t.links.rows)).not.toContain(token);
    const ov: any = await t.svc.overview(PARENT);
    expect(ov.invitations).toHaveLength(3);
    expect(ov.invitations.every((i: any) => i.teen === null)).toBe(true);
  });

  it("invites need a password check and refuse children under 13 or adults for new accounts", async () => {
    const t = setup();
    await t.svc.activate(PARENT, REAUTH, true);
    await expect(t.svc.invite(PARENT, {}, { mode: "existing", identifier: "tina", relationship: "parent" })).rejects.toThrow(ForbiddenException);
    await expect(t.svc.invite(PARENT, REAUTH, { mode: "new", firstName: "Kid", email: "k@example.org", dateOfBirth: ymd(10), countryCode: "US", relationship: "parent" })).rejects.toThrow("under 13");
    await expect(t.svc.invite(PARENT, REAUTH, { mode: "new", firstName: "Big", email: "b@example.org", dateOfBirth: ymd(20), countryCode: "US", relationship: "parent" })).rejects.toThrow("teens");
    await t.svc.invite(PARENT, REAUTH, { mode: "new", firstName: "Nia", email: "nia@example.org", dateOfBirth: ymd(14), countryCode: "US", relationship: "parent" });
    expect(t.mails.at(-1).to).toBe("nia@example.org");
    expect(JSON.stringify(t.links.rows.at(-1))).not.toContain(ymd(14));
  });

  it("only the invited teen can accept, with an explicit confirmation", async () => {
    const t = setup();
    await t.svc.activate(PARENT, REAUTH, true);
    await t.svc.invite(PARENT, REAUTH, { mode: "existing", identifier: "tina@example.org", relationship: "parent" });
    const token = t.mails[0].text.match(/token=([A-Za-z0-9_-]+)/)[1];
    await expect(t.svc.respondAsTeen(TEEN2, { token, accept: true, confirm: true })).rejects.toThrow("different account");
    await expect(t.svc.respondAsTeen(OTHER_ADULT, { token, accept: true, confirm: true })).rejects.toThrow(ForbiddenException);
    await expect(t.svc.respondAsTeen(TEEN, { token, accept: true })).rejects.toThrow("Confirm");
    const me: any = await t.svc.respondAsTeen(TEEN, { token, accept: true, confirm: true });
    expect(me.teen.supervised).toBe(true);
    expect(me.teen.guardians[0].name).toBe("Marie Joseph");
    // The token can't be used twice.
    await expect(t.svc.respondAsTeen(TEEN, { token, accept: true, confirm: true })).rejects.toThrow("no longer valid");
  });

  it("restrictions apply to the teen's API access and can only be changed by their own guardian", async () => {
    const t = await guardianWithTeen();
    expect(await t.svc.isFeatureBlocked(TEEN, "messages")).toBe(false);
    await t.svc.setRestrictions(PARENT, t.linkId, { restrictions: { messages: "restricted", live: "requires_approval" } });
    expect(await t.svc.isFeatureBlocked(TEEN, "messages")).toBe(true);
    expect(await t.svc.isFeatureBlocked(TEEN, "live")).toBe(true);
    expect(await t.svc.isFeatureBlocked(TEEN, "events")).toBe(false);
    expect(await t.svc.isFeatureBlocked(PARENT, "messages")).toBe(false);
    await t.svc.activate(OTHER_ADULT, REAUTH, true);
    await expect(t.svc.setRestrictions(OTHER_ADULT, t.linkId, { restrictions: { messages: "allowed" } })).rejects.toThrow("not found");
    await expect(t.svc.setRestrictions(TEEN, t.linkId, { restrictions: { messages: "allowed" } })).rejects.toThrow(ForbiddenException);
  });

  it("the API interceptor refuses restricted features and leaves safety routes open", async () => {
    const t = await guardianWithTeen();
    await t.svc.setRestrictions(PARENT, t.linkId, { restrictions: { messages: "restricted" } });
    const icp = new FamilyAccessInterceptor(t.svc);
    class Messages {}
    class Support {}
    Reflect.defineMetadata(PATH_METADATA, "messages/conversations", Messages);
    Reflect.defineMetadata(PATH_METADATA, "support", Support);
    const ctx = (user: any, cls: any): any => ({ getType: () => "http", switchToHttp: () => ({ getRequest: () => ({ user }) }), getClass: () => cls });
    const next = { handle: () => of("ok") };
    await expect(icp.intercept(ctx({ id: TEEN }, Messages), next)).rejects.toMatchObject({ response: { code: "FAMILY_RESTRICTED", feature: "messages" } });
    expect(await lastValueFrom(await icp.intercept(ctx({ id: TEEN }, Support), next))).toBe("ok");
    expect(await lastValueFrom(await icp.intercept(ctx({ id: PARENT }, Messages), next))).toBe("ok");
    expect(await lastValueFrom(await icp.intercept(ctx(null, Messages), next))).toBe("ok");
  });

  it("approval requests give temporary or lasting access", async () => {
    const t = await guardianWithTeen();
    await t.svc.setRestrictions(PARENT, t.linkId, { restrictions: { messages: "requires_approval", live: "restricted" } });
    await expect(t.svc.createRequest(TEEN, { type: "feature_access", feature: "events" })).rejects.toThrow("isn't restricted");
    await t.svc.createRequest(TEEN, { type: "feature_access", feature: "messages", message: "group project" });
    await expect(t.svc.createRequest(TEEN, { type: "feature_access", feature: "messages" })).rejects.toThrow("already asked");
    const ov: any = await t.svc.overview(PARENT);
    const reqId = ov.requests[0].id;
    await t.svc.decide(PARENT, reqId, { action: "approve", duration: "1h" });
    const me: any = await t.svc.me(TEEN);
    expect(me.teen.access.messages).toBe("temporarily_allowed");
    expect(await t.svc.isFeatureBlocked(TEEN, "messages")).toBe(false);
    await t.svc.createRequest(TEEN, { type: "feature_access", feature: "live" });
    const ov2: any = await t.svc.overview(PARENT);
    await t.svc.decide(PARENT, ov2.requests.find((r: any) => r.feature === "live").id, { action: "approve", duration: "always" });
    expect((await t.svc.me(TEEN) as any).teen.access.live).toBe("allowed");
    expect(t.notes.some((n) => n.recipientId === TEEN && n.title === "Request approved")).toBe(true);
  });

  it("a teen's report goes to safety staff without telling the guardian or lifting restrictions", async () => {
    const t = await guardianWithTeen();
    t.User.rows.push({ _id: new Types.ObjectId(), role: "super_admin", username: "staff" });
    await t.svc.setRestrictions(PARENT, t.linkId, { restrictions: { messages: "restricted" } });
    const before = t.notes.filter((n) => n.recipientId === PARENT).length;
    await t.svc.report(TEEN, t.linkId, "not my parent");
    expect(t.notes.filter((n) => n.recipientId === PARENT).length).toBe(before);
    expect(t.notes.some((n) => n.title === "A teen reported a guardian connection")).toBe(true);
    expect(await t.svc.isFeatureBlocked(TEEN, "messages")).toBe(true);
    await expect(t.svc.report(TEEN2, t.linkId, "x")).rejects.toThrow("not found");
  });

  it("revoking needs a password check and removes access at once", async () => {
    const t = await guardianWithTeen();
    await t.svc.setRestrictions(PARENT, t.linkId, { restrictions: { messages: "restricted" } });
    await expect(t.svc.revoke(PARENT, {}, t.linkId)).rejects.toThrow(ForbiddenException);
    await t.svc.revoke(PARENT, REAUTH, t.linkId);
    expect(await t.svc.isFeatureBlocked(TEEN, "messages")).toBe(false);
    expect((await t.svc.me(TEEN) as any).teen.supervised).toBe(false);
  });

  it("supervision ends when the teen turns 18", async () => {
    const t = await guardianWithTeen();
    await t.svc.setRestrictions(PARENT, t.linkId, { restrictions: { messages: "restricted" } });
    t.User.rows.find((u: any) => String(u._id) === TEEN).birthDate = ymd(18, 1);
    t.svc.invalidate(TEEN);
    expect(await t.svc.isFeatureBlocked(TEEN, "messages")).toBe(false);
    expect(t.links.rows[0].status).toBe("ended_adulthood");
    const me: any = await t.svc.me(TEEN);
    expect(me.role).toBe("adult");
  });

  it("teens can ask an adult to be their guardian without learning whether the account exists", async () => {
    const t = setup();
    const a = await t.svc.requestGuardian(TEEN, { identifier: "marie", relationship: "parent" });
    const b = await t.svc.requestGuardian(TEEN, { identifier: "ghost@example.org", relationship: "parent" });
    const c = await t.svc.requestGuardian(TEEN, { identifier: "leo", relationship: "parent" });
    expect(a).toEqual(b);
    expect(b).toEqual(c);
    expect(t.links.rows).toHaveLength(1);
    const linkId = String(t.links.rows[0]._id);
    // The adult has to turn on Family Management and confirm their password to accept.
    await expect(t.svc.respondAsGuardian(PARENT, REAUTH, linkId, true)).rejects.toThrow(ForbiddenException);
    await t.svc.activate(PARENT, REAUTH, true);
    await expect(t.svc.respondAsGuardian(PARENT, {}, linkId, true)).rejects.toThrow(ForbiddenException);
    await t.svc.respondAsGuardian(PARENT, REAUTH, linkId, true);
    expect((await t.svc.me(TEEN) as any).teen.supervised).toBe(true);
    await expect(t.svc.requestGuardian(KID, { identifier: "marie" })).rejects.toThrow(ForbiddenException);
  });

  it("a teen never sees guardian administration and a guardian only sees their own teens", async () => {
    const t = await guardianWithTeen();
    const teenView: any = await t.svc.me(TEEN);
    expect(teenView.role).toBe("teen");
    expect(teenView.counts).toBeUndefined();
    await expect(t.svc.overview(TEEN)).rejects.toThrow(ForbiddenException);
    await t.svc.activate(OTHER_ADULT, REAUTH, true);
    const other: any = await t.svc.overview(OTHER_ADULT);
    expect(other.teens).toHaveLength(0);
    const mine: any = await t.svc.overview(PARENT);
    expect(mine.teens[0].teen.name).toBe("Tina");
    expect(mine.teens[0].teen).not.toHaveProperty("email");
  });
});
