/**
 * Fockis Connect: category templates, answer validation, form tokens, dates.
 */
// Services & Schedules is a separate module; these tests cover Connect only.
jest.mock('../schedules/schedules-public.service', () => ({ PublicScheduleService: class {} }));
import { buildTemplate, categoryOf, isShown } from "./connect-templates";
import { checkFormToken, dayIn, issueFormToken, shiftDay, validateAnswers } from "./connect.service";

const ctx = (extra: Partial<Parameters<typeof validateAnswers>[2]> = {}) => ({
  today: "2026-11-29",
  branchIds: new Set(["b1", "b2"]),
  services: (branchId: string) => (branchId === "b1" ? ["Sunday Worship 10:00 AM"] : ["Sunday Worship 10:00 AM", "Bible Study Wed 7:00 PM"]),
  ...extra,
});

describe("category templates", () => {
  it("maps organization types to categories", () => {
    expect(categoryOf("church")).toBe("faith");
    expect(categoryOf("university")).toBe("education");
    expect(categoryOf("company")).toBe("business");
    expect(categoryOf("sports_club")).toBe("sports");
    expect(categoryOf("something_new")).toBe("other");
  });

  it("gives each category its own title, button and questions", () => {
    const church = buildTemplate("church", "Grace Church");
    expect(church.title).toBe("Church Connect Card");
    expect(church.buttonLabel).toBe("I'm Visiting");
    expect(church.fields.map((f) => f.id)).toEqual(expect.arrayContaining(["service", "heardAbout", "interests", "prayerRequest"]));

    const school = buildTemplate("university", "State U");
    expect(school.title).toBe("Campus Visitor Registration");
    expect(school.buttonLabel).toBe("Register Your Campus Visit");
    expect(school.fields.find((f) => f.id === "branchId")?.label).toBe("Campus");
    expect(school.fields.some((f) => f.id === "prayerRequest")).toBe(false);

    const biz = buildTemplate("company", "Acme");
    expect(biz.title).toBe("Business Visitor Registration");
    expect(biz.fields.map((f) => f.id)).toEqual(expect.arrayContaining(["company", "jobTitle", "visiting", "appointmentRef"]));

    expect(buildTemplate("sports_club", "FC").membershipLabel).toBe("Join Our Club");
    expect(buildTemplate("other", "X").title).toBe("Visitor Registration");
  });

  it("non-church faith groups don't get church wording", () => {
    const t = buildTemplate("mosque", "Masjid");
    expect(t.title).toBe("Connect Card");
    expect(t.confirmation).not.toMatch(/church/i);
  });

  it("applies field modes but never hides the name or visit date", () => {
    const t = buildTemplate("church", "G", { firstName: "hidden", visitDate: "optional", email: "required", heardAbout: "hidden", bogus: "required" });
    expect(t.fields.find((f) => f.id === "firstName")?.mode).toBe("required");
    expect(t.fields.find((f) => f.id === "visitDate")?.mode).toBe("required");
    expect(t.fields.find((f) => f.id === "email")?.mode).toBe("required");
    expect(t.fields.find((f) => f.id === "heardAbout")?.mode).toBe("hidden");
  });

  it("does not require both email and phone by default, and consent is optional", () => {
    const t = buildTemplate("church", "G");
    expect(t.fields.find((f) => f.id === "email")?.mode).toBe("optional");
    expect(t.fields.find((f) => f.id === "phone")?.mode).toBe("optional");
    expect(t.fields.find((f) => f.id === "contactConsent")?.mode).toBe("optional");
  });

  it("shows the prayer field only when prayer is chosen", () => {
    const prayer = buildTemplate("church", "G").fields.find((f) => f.id === "prayerRequest")!;
    expect(isShown(prayer, { interests: ["learn_more"] })).toBe(false);
    expect(isShown(prayer, { interests: ["prayer"] })).toBe(true);
  });
});

describe("answer validation", () => {
  const church = buildTemplate("church", "Grace Church");
  const base = { firstName: "Marie", lastName: "Joseph", visitDate: "2026-11-29", firstTime: "yes" };

  it("accepts a minimal card and keeps label/value snapshots", () => {
    const r = validateAnswers(church, base, ctx());
    expect(r.values.firstName).toBe("Marie");
    expect(r.responses.find((x) => x.id === "firstTime")?.value).toBe("Yes, this is my first visit");
  });

  it("requires the required fields", () => {
    expect(() => validateAnswers(church, { ...base, firstName: "" }, ctx())).toThrow(/First name is required/);
    expect(() => validateAnswers(church, { ...base, firstTime: undefined }, ctx())).toThrow(/first visit/);
  });

  it("checks formats and option lists", () => {
    expect(() => validateAnswers(church, { ...base, email: "nope" }, ctx())).toThrow(/valid email/);
    expect(() => validateAnswers(church, { ...base, phone: "call me" }, ctx())).toThrow(/valid phone/);
    expect(() => validateAnswers(church, { ...base, heardAbout: "hacker" }, ctx())).toThrow(/options/);
    expect(() => validateAnswers(church, { ...base, interests: ["prayer", "admin"] }, ctx())).toThrow(/options/);
  });

  it("only accepts real locations and that location's services", () => {
    expect(() => validateAnswers(church, { ...base, branchId: "zzz" }, ctx())).toThrow(/locations/);
    expect(() => validateAnswers(church, { ...base, branchId: "b1", service: "Bible Study Wed 7:00 PM" }, ctx())).toThrow(/services/);
    expect(validateAnswers(church, { ...base, branchId: "b2", service: "Bible Study Wed 7:00 PM" }, ctx()).values.service).toBe("Bible Study Wed 7:00 PM");
  });

  it("keeps prayer requests apart from the other answers", () => {
    const r = validateAnswers(church, { ...base, interests: ["prayer"], prayerRequest: "For my mother" }, ctx());
    expect(r.privateResponses).toEqual([{ id: "prayerRequest", label: "Prayer request (optional)", value: "For my mother" }]);
    expect(r.responses.some((x) => x.id === "prayerRequest")).toBe(false);
  });

  it("drops answers to questions that are not showing", () => {
    const r = validateAnswers(church, { ...base, interests: ["events"], prayerRequest: "hidden text" }, ctx());
    expect(r.values.prayerRequest).toBeUndefined();
    expect(r.privateResponses).toHaveLength(0);
  });

  it("limits the visit date to today or the last 30 days", () => {
    expect(() => validateAnswers(church, { ...base, visitDate: "2026-12-05" }, ctx())).toThrow(/future/);
    expect(() => validateAnswers(church, { ...base, visitDate: "2026-09-01" }, ctx())).toThrow(/30 days/);
  });

  it("consent is false unless ticked", () => {
    expect(validateAnswers(church, base, ctx()).values.contactConsent).toBe(false);
    expect(validateAnswers(church, { ...base, contactConsent: true }, ctx()).values.contactConsent).toBe(true);
  });
});

describe("form token and dates", () => {
  const org = "65f0000000000000000000aa";
  it("refuses forms sent too fast, too late, forged, or for another organization", () => {
    const now = Date.parse("2026-11-29T12:00:00Z");
    const token = issueFormToken(org, now);
    expect(checkFormToken(token, org, now + 500)).toBe("too_fast");
    expect(checkFormToken(token, org, now + 5_000)).toBe("ok");
    expect(checkFormToken(token, org, now + 13 * 3600_000)).toBe("expired");
    expect(checkFormToken(token, "65f0000000000000000000bb", now + 5_000)).toBe("invalid");
    expect(checkFormToken(token.slice(0, -2) + "xx", org, now + 5_000)).toBe("invalid");
    expect(checkFormToken(undefined, org, now)).toBe("invalid");
  });
  it("uses the organization's time zone for the visit day", () => {
    const late = new Date("2026-11-30T03:00:00Z"); // Nov 29, 10 PM in New York
    expect(dayIn("America/New_York", late)).toBe("2026-11-29");
    expect(dayIn("UTC", late)).toBe("2026-11-30");
    expect(dayIn("Not/AZone", late)).toBe("2026-11-30");
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
  });
});
