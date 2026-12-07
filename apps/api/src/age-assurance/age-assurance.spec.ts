import * as bcrypt from "bcryptjs";
import { Types } from "mongoose";

import { fakeModel } from "../org/invitations/invitations.fake";
import { AuthRegistrationService } from "../auth/auth-registration.service";
import { AgeAssuranceService } from "../policy-center/services/age-assurance.service";
import { DataRequestsService } from "../policy-center/services/data-requests.service";
import { UserCenterService } from "../policy-center/services/user-center.service";
import { REGIONAL_AGE_RULES, ageGroupOf, checkAge, maskDateOfBirth, parseDateOfBirth } from "./age.rules";

const at = (iso: string) => new Date(`${iso}T12:00:00Z`);

/* The fake model's countDocuments returns a promise; the services call .exec(). */
function model(unique: string[][] = []) {
  const m = fakeModel(unique);
  const count = m.countDocuments;
  m.countDocuments = (f: any) => {
    const p = count(f);
    return { exec: () => p, then: (a: any, b: any) => p.then(a, b) };
  };
  return m;
}

function connection() {
  const models: Record<string, any> = {
    User: model(),
    Policy: model(),
    PolicyAcceptance: model([["userId", "versionId"]]),
    UserConsent: model(),
    UserConsentEvent: model(),
    UserPrivacySettings: model(),
    UserPolicyActivity: model(),
  };
  return { models } as any;
}

async function seedPolicies(conn: any, n = 7) {
  const ids: string[] = [];
  for (let i = 0; i < n; i += 1) {
    const versionId = new Types.ObjectId();
    await conn.models.Policy.create({ slug: `p${i}`, legacySlugs: [], title: `Policy ${i}`, status: "published", requiredAcceptance: true, publishedVersion: "1.0", publishedVersionId: versionId });
    ids.push(String(versionId));
  }
  // Published but optional: never required at sign-up.
  await conn.models.Policy.create({ slug: "cookie-policy", title: "Cookie Policy", status: "published", requiredAcceptance: false, publishedVersion: "1.0", publishedVersionId: new Types.ObjectId() });
  return ids;
}

const legacy = { termsAccepted: true, acceptedPolicies: ["terms", "privacy", "community-guidelines", "child-safety", "payments", "shop-advertising", "copyright"], policyAcceptanceVersion: "2026-10-17" };

function registration(conn?: any) {
  const created: any[] = [];
  const users = {
    findByEmail: async () => null,
    create: async (u: any) => {
      const doc = { ...u, _id: new Types.ObjectId() };
      created.push(doc);
      if (conn) conn.models.User.rows.push(doc);
      return doc;
    },
  };
  const svc = new AuthRegistrationService(users as any, { validateNewPassword: async () => undefined } as any, conn);
  return { svc, created };
}

const years = (n: number) => {
  const d = new Date();
  return `${d.getUTCFullYear() - n}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
};
// Today minus n years, plus one day: the person turns n tomorrow.
const almost = (n: number) => {
  const d = new Date(Date.UTC(new Date().getUTCFullYear() - n, new Date().getUTCMonth(), new Date().getUTCDate() + 1));
  return d.toISOString().slice(0, 10);
};

describe("age rules", () => {
  it("classifies by age on today's UTC date, birthdays included", () => {
    const now = at("2026-12-07");
    expect(checkAge("2013-12-07", "US", now)).toMatchObject({ valid: true, age: 13, ageGroup: "teen", eligible: true });
    expect(checkAge("2013-12-08", "US", now)).toMatchObject({ valid: true, age: 12, ageGroup: "under_minimum", eligible: false });
    expect(checkAge("2008-12-07", "US", now)).toMatchObject({ age: 18, ageGroup: "adult" });
    expect(checkAge("2008-12-08", "US", now)).toMatchObject({ age: 17, ageGroup: "teen" });
  });

  it("handles 29 February birthdays and leap years", () => {
    expect(checkAge("2012-02-29", "", at("2025-02-28"))).toMatchObject({ age: 12, eligible: false });
    expect(checkAge("2012-02-29", "", at("2025-03-01"))).toMatchObject({ age: 13, eligible: true });
    expect(checkAge("2012-02-29", "", at("2024-02-29"))).toMatchObject({ age: 12 });
    expect(parseDateOfBirth("2024-02-29")).toEqual({ y: 2024, m: 2, d: 29 });
    expect(parseDateOfBirth("2023-02-29")).toBeNull();
  });

  it("rejects missing, malformed, future and implausible dates", () => {
    const now = at("2026-12-07");
    expect(checkAge("", "", now)).toEqual({ valid: false, reason: "missing" });
    expect(checkAge(undefined, "", now)).toEqual({ valid: false, reason: "missing" });
    for (const bad of ["2010-13-01", "2010-04-31", "07/12/2010", "abc", "2010-1-1"]) expect(checkAge(bad, "", now)).toEqual({ valid: false, reason: "invalid" });
    expect(checkAge("2026-12-08", "", now)).toEqual({ valid: false, reason: "future" });
    expect(checkAge("1890-01-01", "", now)).toEqual({ valid: false, reason: "implausible" });
  });

  it("lets a country only make the ages stricter", () => {
    const now = at("2026-12-07");
    REGIONAL_AGE_RULES.XX = { minimumAge: 16, adultAge: 19 };
    REGIONAL_AGE_RULES.YY = { minimumAge: 10, adultAge: 16 };
    try {
      expect(checkAge("2011-01-01", "XX", now)).toMatchObject({ age: 15, ageGroup: "under_minimum", minimumAge: 16 });
      expect(checkAge("2008-01-01", "xx", now)).toMatchObject({ age: 18, ageGroup: "teen", adultAge: 19 });
      expect(checkAge("2013-12-08", "YY", now)).toMatchObject({ age: 12, ageGroup: "under_minimum", minimumAge: 13 });
      expect(checkAge("2009-01-01", "YY", now)).toMatchObject({ age: 17, ageGroup: "teen", adultAge: 18 });
    } finally {
      delete REGIONAL_AGE_RULES.XX;
      delete REGIONAL_AGE_RULES.YY;
    }
  });

  it("masks the date and reports unknown without a usable date", () => {
    expect(maskDateOfBirth("2010-05-04")).toBe("••/••/2010");
    expect(maskDateOfBirth("")).toBe("");
    expect(ageGroupOf({ birthDate: "" })).toBe("unknown");
    expect(ageGroupOf({ birthDate: years(30) })).toBe("adult");
  });
});

describe("registration age and consent", () => {
  const base = (dateOfBirth: string, extra: Record<string, unknown> = {}, versions?: string[]) => ({ ...legacy, acceptedPolicyVersions: versions, ...extra, dateOfBirth });
  const run = (svc: AuthRegistrationService, c: any) =>
    svc.register("new.user", "new@example.com", "Str0ng!Passw0rd", "New", "User", "US", { ...c, dateOfBirth: undefined }, { dateOfBirth: c.dateOfBirth });

  it("refuses under-13 sign-ups on the server and creates nothing", async () => {
    const conn = connection();
    const ids = await seedPolicies(conn);
    const { svc, created } = registration(conn);
    await expect(run(svc, base(almost(13), {}, ids))).rejects.toMatchObject({ response: { code: "AGE_INELIGIBLE", minimumAge: 13 } });
    await expect(run(svc, base(years(5), {}, ids))).rejects.toMatchObject({ response: { code: "AGE_INELIGIBLE" } });
    expect(created).toHaveLength(0);
    expect(conn.models.PolicyAcceptance.rows).toHaveLength(0);
  });

  it("requires a valid date of birth", async () => {
    const { svc, created } = registration();
    await expect(run(svc, base(""))).rejects.toMatchObject({ response: { code: "AGE_INVALID", reason: "missing" } });
    await expect(run(svc, base("2030-01-01"))).rejects.toMatchObject({ response: { reason: "future" } });
    await expect(run(svc, base("2010-02-30"))).rejects.toMatchObject({ response: { reason: "invalid" } });
    expect(created).toHaveLength(0);
  });

  it("creates an adult account, records each policy version and the marketing opt-in", async () => {
    const conn = connection();
    const ids = await seedPolicies(conn);
    const { svc, created } = registration(conn);
    const res: any = await run(svc, base(years(30), { marketingEmails: true }, ids));
    expect(res.user.ageGroup).toBe("adult");
    expect(res.policiesAccepted).toBe(7);
    expect(res.marketingEmails).toBe(true);
    const u = created[0];
    expect(u.birthDate).toBe(years(30));
    expect(u.ageAssurance).toMatchObject({ status: "eligibility_determined", method: "self_declared", ageGroup: "adult", verifiedAt: null });
    expect(u.isPrivate).toBeUndefined();
    const rows = conn.models.PolicyAcceptance.rows;
    expect(rows.map((r: any) => String(r.versionId)).sort()).toEqual([...ids].sort());
    expect(rows.every((r: any) => r.source === "registration" && r.userId === String(u._id) && r.jurisdiction === "US")).toBe(true);
    expect(conn.models.UserConsent.rows[0].choices.marketing_emails).toBe(true);
    expect(conn.models.UserConsentEvent.rows[0]).toMatchObject({ changes: { marketing_emails: true }, source: "registration" });
    expect(conn.models.UserPrivacySettings.rows).toHaveLength(0);
  });

  it("records a declined marketing box as no", async () => {
    const conn = connection();
    const ids = await seedPolicies(conn);
    const { svc } = registration(conn);
    const res: any = await run(svc, base(years(40), {}, ids));
    expect(res.marketingEmails).toBe(false);
    expect(conn.models.UserConsent.rows[0].choices.marketing_emails).toBe(false);
  });

  it("gives a 13–17 sign-up a protected teen account and never enrolls it in marketing", async () => {
    const conn = connection();
    const ids = await seedPolicies(conn);
    const { svc, created } = registration(conn);
    const res: any = await run(svc, base(years(15), { marketingEmails: true }, ids));
    expect(res.user.ageGroup).toBe("teen");
    expect(res.marketingEmails).toBe(false);
    expect(created[0]).toMatchObject({ isPrivate: true, ageAssurance: { ageGroup: "teen", status: "eligibility_determined" } });
    expect(conn.models.UserConsent.rows[0].choices).toMatchObject({ marketing_emails: false, promotional_notifications: false, advertising_cookies: false, product_announcements: false });
    expect(conn.models.UserPrivacySettings.rows[0]).toMatchObject({ messaging: "friends", comments: "friends" });
  });

  it("asks for a new review when a required policy version changed", async () => {
    const conn = connection();
    const ids = await seedPolicies(conn);
    const { svc, created } = registration(conn);
    await expect(run(svc, base(years(30), {}, ids.slice(1)))).rejects.toMatchObject({ response: { code: "POLICIES_CHANGED", policies: ["p0"] } });
    await expect(run(svc, base(years(30), {}, undefined))).rejects.toMatchObject({ response: { code: "POLICIES_CHANGED" } });
    expect(created).toHaveLength(0);
  });

  it("refuses a password that contains the name, username or email", async () => {
    const { svc, created } = registration();
    const go = (pw: string) => svc.register("new.user", "new@example.com", pw, "Jeanne", "Pierre", "US", { ...legacy } as any, { dateOfBirth: years(30) });
    await expect(go("Jeanne!2026safe")).rejects.toMatchObject({ status: 400 });
    await expect(go("xx-NEW.USER-99!aA")).rejects.toMatchObject({ status: 400 });
    await expect(go("pierre#Strong99")).rejects.toMatchObject({ status: 400 });
    expect(created).toHaveLength(0);
    await expect(go("Str0ng!Passw0rd")).resolves.toBeTruthy();
  });

  it("still works without the policy collections (legacy fields only)", async () => {
    const { svc, created } = registration(undefined);
    const res: any = await run(svc, base(years(25)));
    expect(res.policiesAccepted).toBe(0);
    expect(created[0].acceptedPolicies).toHaveLength(7);
  });
});

describe("teen limits in Policy Center settings", () => {
  function center(conn: any) {
    const common = { users: conn.models.User, model: (n: string) => conn.models[n] };
    return new UserCenterService(conn.models.UserPrivacySettings, conn.models.UserConsent, conn.models.UserConsentEvent, model(), { forUser: async () => [] } as any, common as any, { add: async () => undefined, list: async () => [] } as any);
  }

  it("blocks promotional consents and 'everyone' audiences for teens only", async () => {
    const conn = connection();
    const teen = { _id: new Types.ObjectId(), birthDate: years(14), countryCode: "US", isPrivate: true };
    const adult = { _id: new Types.ObjectId(), birthDate: years(30), countryCode: "US", isPrivate: false };
    conn.models.User.rows.push(teen, adult);
    const svc = center(conn);
    await expect(svc.updateConsent(String(teen._id), { key: "marketing_emails", value: true })).rejects.toMatchObject({ status: 403 });
    await expect(svc.updateConsent(String(teen._id), { key: "advertising_cookies", value: true })).rejects.toMatchObject({ status: 403 });
    await expect(svc.updateConsent(String(teen._id), { key: "marketing_emails", value: false })).resolves.toBeTruthy();
    await expect(svc.updatePrivacy(String(teen._id), { messaging: "everyone" } as any)).rejects.toMatchObject({ status: 403 });
    await expect(svc.updatePrivacy(String(teen._id), { messaging: "friends" } as any)).resolves.toMatchObject({ messaging: "friends", teenAccount: true });
    const c: any = await svc.updateConsent(String(adult._id), { key: "marketing_emails", value: true });
    expect(c.choices.marketing_emails).toBe(true);
    expect(c.restricted).toEqual([]);
    const t: any = await svc.getConsent(String(teen._id));
    expect(t.restricted).toContain("marketing_emails");
  });
});

describe("Settings → Age Assurance", () => {
  async function setup(user: Record<string, unknown>) {
    const conn = connection();
    const requests = model();
    const doc = { _id: new Types.ObjectId(), countryCode: "US", password: await bcrypt.hash("Right!Passw0rd1", 4), ...user };
    conn.models.User.rows.push(doc);
    const audit: any[] = [];
    const common = { users: conn.models.User, model: (n: string) => conn.models[n], connectionRef: conn, notify: async () => undefined, staffWith: async () => [], people: async () => new Map(), person: () => null };
    const activity = { add: async () => undefined };
    const auditSvc = { record: async (e: any) => void audit.push(e) };
    const dataRequests = new DataRequestsService(requests, model(), model(), {} as any, common as any, {} as any, activity as any, auditSvc as any);
    const svc = new AgeAssuranceService(conn, requests, dataRequests, common as any, auditSvc as any, activity as any);
    return { conn, svc, requests, dataRequests, audit, id: String(doc._id), doc };
  }

  it("shows a masked, self-declared record and never claims verification", async () => {
    const { svc, id } = await setup({ birthDate: years(15), ageAssurance: { status: "eligibility_determined", method: "self_declared", ageGroup: "teen" } });
    const s: any = await svc.status(id);
    expect(s).toMatchObject({ ageGroup: "teen", eligibility: "eligible", status: "eligibility_determined", method: "self_declared", independentlyVerified: false, minimumAge: 13 });
    expect(s.maskedDateOfBirth).toMatch(/^••\/••\/\d{4}$/);
    expect(s.protections.length).toBeGreaterThan(0);
    expect(JSON.stringify(s)).not.toContain(years(15));
  });

  it("migrates an existing profile date of birth without overwriting it", async () => {
    const { svc, id, conn } = await setup({ birthDate: years(40), ageAssurance: null });
    const s: any = await svc.status(id);
    expect(s).toMatchObject({ ageGroup: "adult", status: "self_declared", method: "self_declared_profile" });
    expect(conn.models.User.rows[0].birthDate).toBe(years(40));
  });

  it("lets an account with no date of birth add one once", async () => {
    const { svc, id, conn } = await setup({ birthDate: "" });
    expect(await svc.status(id)).toMatchObject({ dateOfBirthOnRecord: false, status: "not_provided", canAddDateOfBirth: true });
    await svc.addDateOfBirth(id, { dateOfBirth: years(16) }, {});
    expect(conn.models.User.rows[0]).toMatchObject({ birthDate: years(16), isPrivate: true, ageAssurance: { ageGroup: "teen", method: "self_declared" } });
    expect(conn.models.UserPrivacySettings.rows[0]).toMatchObject({ messaging: "friends" });
    await expect(svc.addDateOfBirth(id, { dateOfBirth: years(30) }, {})).rejects.toMatchObject({ status: 409 });
  });

  it("flags an existing under-minimum account for review instead of deleting it", async () => {
    const { svc, id, conn } = await setup({ birthDate: "" });
    const s: any = await svc.addDateOfBirth(id, { dateOfBirth: years(10) }, {});
    expect(s).toMatchObject({ eligibility: "not_eligible", status: "additional_verification_required" });
    expect(conn.models.User.rows).toHaveLength(1);
  });

  it("needs the password for a correction and applies it only when staff complete it", async () => {
    const { svc, id, requests, dataRequests, conn, audit } = await setup({ birthDate: years(15), ageAssurance: { status: "eligibility_determined", method: "self_declared", ageGroup: "teen" } });
    const dto = { dateOfBirth: years(19), reason: "I typed the wrong year when I signed up.", currentPassword: "nope" };
    await expect(svc.requestCorrection(id, dto, {})).rejects.toMatchObject({ status: 400 });
    expect(requests.rows).toHaveLength(0);
    expect(audit.map((a) => a.action)).toContain("age_correction_reauth_failed");
    expect(JSON.stringify(audit)).not.toContain("nope");

    const s: any = await svc.requestCorrection(id, { ...dto, currentPassword: "Right!Passw0rd1" }, {});
    expect(s.pendingCorrection).toBeTruthy();
    expect(s.canRequestCorrection).toBe(false);
    expect(requests.rows[0]).toMatchObject({ field: "birth_date", requestedValue: years(19), status: "pending" });
    expect(conn.models.User.rows[0].birthDate).toBe(years(15));
    await expect(svc.requestCorrection(id, { ...dto, currentPassword: "Right!Passw0rd1" }, {})).rejects.toMatchObject({ status: 409 });

    await dataRequests.resolveCorrection("staff1", "super_admin", String(requests.rows[0]._id), { status: "completed", response: "Checked and updated." }, {});
    expect(conn.models.User.rows[0]).toMatchObject({ birthDate: years(19), ageAssurance: { ageGroup: "adult", method: "staff_reviewed_correction", status: "eligibility_determined", verifiedAt: null } });
    expect(audit.map((a) => a.action)).toContain("age_dob_corrected");
    expect(await svc.status(id)).toMatchObject({ ageGroup: "adult", protections: [], lastCorrection: { status: "completed" } });
  });

  it("leaves the date alone when staff reject the correction", async () => {
    const { svc, id, requests, dataRequests, conn } = await setup({ birthDate: years(15), ageAssurance: { status: "eligibility_determined", method: "self_declared", ageGroup: "teen" } });
    await svc.requestCorrection(id, { dateOfBirth: years(20), reason: "Please change it to an adult date.", currentPassword: "Right!Passw0rd1" }, {});
    await dataRequests.resolveCorrection("staff1", "super_admin", String(requests.rows[0]._id), { status: "rejected", response: "We couldn't confirm this change." }, {});
    expect(conn.models.User.rows[0].birthDate).toBe(years(15));
  });
});
