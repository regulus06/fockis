/**
 * Fockis age eligibility rules: one place, used by registration, Account
 * Settings → Age Assurance and every teen protection check.
 *
 * Baseline: under 13 cannot register, 13–17 get a protected teen account,
 * 18 and older get a standard account. A country can only make these
 * stricter (a higher minimum or adult age). No country entries are set yet:
 * stricter regional ages need legal review before they are added here.
 *
 * Ages are counted on today's date in UTC, on the server and in the browser,
 * so both always agree. Someone born on 29 February turns a year older on
 * 1 March in years without a 29 February.
 */

export const BASELINE_MINIMUM_AGE = 13;
export const BASELINE_ADULT_AGE = 18;
/** Dates of birth further back than this are treated as typing mistakes. */
export const MAX_PLAUSIBLE_AGE = 120;

export type RegionalAgeRule = { minimumAge?: number; adultAge?: number };

/** Stricter rules by ISO country code. Empty until reviewed by legal. */
export const REGIONAL_AGE_RULES: Record<string, RegionalAgeRule> = {};

export const AGE_GROUPS = ["under_minimum", "teen", "adult", "unknown"] as const;
export type AgeGroup = (typeof AGE_GROUPS)[number];

/**
 * How sure Fockis is about the age:
 * - not_provided: no date of birth on record.
 * - self_declared: the user typed a date of birth; nothing else checked it.
 * - eligibility_determined: a self-declared date of birth was checked against
 *   the age rules (this is what sign-up records). Still not verified.
 * - additional_verification_required: the record needs a staff review.
 * - verified: checked independently. Fockis has no such check yet, so no
 *   code path sets this today.
 */
export const ASSURANCE_STATUSES = ["not_provided", "self_declared", "eligibility_determined", "additional_verification_required", "verified"] as const;
export type AssuranceStatus = (typeof ASSURANCE_STATUSES)[number];

export const ASSURANCE_METHODS = ["none", "self_declared", "self_declared_profile", "staff_reviewed_correction"] as const;
export type AssuranceMethod = (typeof ASSURANCE_METHODS)[number];

/** Optional consents a teen account can never turn on. */
export const TEEN_BLOCKED_CONSENTS = ["marketing_emails", "product_announcements", "promotional_notifications", "advertising_cookies"] as const;

/** Message and comment settings a teen account cannot choose. */
export const TEEN_BLOCKED_AUDIENCES = ["everyone"] as const;

/** Protections a teen account receives, shown in Settings. */
export const TEEN_PROTECTIONS = ["private_profile_default", "limited_messages", "limited_comments", "no_marketing", "no_personalized_ads"] as const;

export type ParsedDate = { y: number; m: number; d: number };

export function rulesFor(countryCode?: string | null) {
  const rule = REGIONAL_AGE_RULES[String(countryCode ?? "").toUpperCase()] ?? {};
  return {
    minimumAge: Math.max(BASELINE_MINIMUM_AGE, rule.minimumAge ?? 0),
    adultAge: Math.max(BASELINE_ADULT_AGE, rule.adultAge ?? 0),
  };
}

/** Strict YYYY-MM-DD that is a real calendar date (so 2023-02-29 fails). */
export function parseDateOfBirth(value: unknown): ParsedDate | null {
  const s = String(value ?? "").trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return { y, m: mo, d };
}

export function todayUtc(now: Date = new Date()): ParsedDate {
  return { y: now.getUTCFullYear(), m: now.getUTCMonth() + 1, d: now.getUTCDate() };
}

export function ageOn(dob: ParsedDate, today: ParsedDate): number {
  let age = today.y - dob.y;
  if (today.m < dob.m || (today.m === dob.m && today.d < dob.d)) age -= 1;
  return age;
}

export type AgeCheck =
  | { valid: false; reason: "missing" | "invalid" | "future" | "implausible" }
  | { valid: true; age: number; ageGroup: Exclude<AgeGroup, "unknown">; eligible: boolean; minimumAge: number; adultAge: number; dateOfBirth: string };

export function checkAge(value: unknown, countryCode?: string | null, now: Date = new Date()): AgeCheck {
  if (value === undefined || value === null || String(value).trim() === "") return { valid: false, reason: "missing" };
  const dob = parseDateOfBirth(value);
  if (!dob) return { valid: false, reason: "invalid" };
  const today = todayUtc(now);
  const dobKey = dob.y * 10000 + dob.m * 100 + dob.d;
  const todayKey = today.y * 10000 + today.m * 100 + today.d;
  if (dobKey > todayKey) return { valid: false, reason: "future" };
  const age = ageOn(dob, today);
  if (age > MAX_PLAUSIBLE_AGE) return { valid: false, reason: "implausible" };
  const { minimumAge, adultAge } = rulesFor(countryCode);
  const ageGroup = age < minimumAge ? "under_minimum" : age < adultAge ? "teen" : "adult";
  return { valid: true, age, ageGroup, eligible: age >= minimumAge, minimumAge, adultAge, dateOfBirth: String(value).trim() };
}

/** Age group of a stored account (unknown when no usable date of birth). */
export function ageGroupOf(user: { birthDate?: unknown; countryCode?: unknown } | null | undefined, now: Date = new Date()): AgeGroup {
  const c = checkAge(user?.birthDate, String(user?.countryCode ?? ""), now);
  return c.valid ? c.ageGroup : "unknown";
}

/** "••/••/2010": the year only, so the full date isn't shown on screen. */
export function maskDateOfBirth(value: unknown): string {
  const dob = parseDateOfBirth(value);
  return dob ? `••/••/${dob.y}` : "";
}

export const AGE_ERROR_MESSAGES: Record<"missing" | "invalid" | "future" | "implausible", string> = {
  missing: "Date of birth is required.",
  invalid: "Enter a valid date of birth.",
  future: "Date of birth can't be in the future.",
  implausible: "Check the year of your date of birth.",
};
