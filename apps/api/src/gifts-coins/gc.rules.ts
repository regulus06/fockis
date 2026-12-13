/**
 * Fockis Gifts & Coins — pure rules (no database).
 *
 * Everything that decides whether a gift may be shown or sent lives here so it
 * can be tested on its own. Services load the facts; `evaluate` decides.
 * Coins are integers. Money is integer cents. No floating-point balances.
 */

export type Lean = Record<string, any>;

/* ------------------------------------------------------------------ features */

export const FEATURES = ["home", "waves", "live", "music", "news", "profile", "messages", "academy", "events", "portfolio", "groups"] as const;
export type FeatureKey = (typeof FEATURES)[number];

export const FEATURE_INFO: Record<FeatureKey, { name: string; description: string; icon: string }> = {
  home: { name: "Home (Feed)", description: "Receive gifts on posts, photos and videos.", icon: "home" },
  waves: { name: "Waves (Reels)", description: "Receive gifts on short videos.", icon: "clapperboard" },
  live: { name: "Live Streaming", description: "Receive gifts during livestreams.", icon: "video" },
  music: { name: "Fockis Music", description: "Receive gifts on music and performances.", icon: "music" },
  news: { name: "News & Media", description: "Receive gifts on articles and media content.", icon: "newspaper" },
  profile: { name: "User Profile", description: "Receive gifts directly on public profiles.", icon: "user" },
  messages: { name: "Messages", description: "Receive gifts in eligible conversations.", icon: "message" },
  academy: { name: "Fockis Academy", description: "Receive appreciation gifts on eligible educational content.", icon: "graduation" },
  events: { name: "Events", description: "Receive gifts on eligible events and performances.", icon: "calendar" },
  portfolio: { name: "Portfolio", description: "Receive gifts on published projects and portfolios.", icon: "folder" },
  groups: { name: "Groups", description: "Receive gifts on eligible group content.", icon: "users" },
};

/**
 * Initial availability. Live and Feed gifting already work today, and Waves and
 * Profiles are wired in this release; the rest start off until an administrator
 * turns them on (these are starting values, not hard rules).
 */
export const FEATURE_DEFAULT_ON: Record<FeatureKey, boolean> = {
  home: true,
  waves: true,
  live: true,
  profile: true,
  music: false,
  news: false,
  messages: false,
  academy: false,
  events: false,
  portfolio: false,
  groups: false,
};

/** Features whose gift button is actually wired into the app in this release. */
export const WIRED_FEATURES: FeatureKey[] = ["home", "waves", "live", "profile"];

export const AUDIENCES = ["everyone", "followers", "friends", "nobody"] as const;
export type Audience = (typeof AUDIENCES)[number];

export const CONTENT_MODES = ["default", "allow", "disable"] as const;
export type ContentMode = (typeof CONTENT_MODES)[number];

export const CONTENT_TYPES = ["post", "wave", "live", "profile", "song", "article", "event", "project", "lesson", "group_post", "conversation"] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];

/** Post types (posts collection) → feature. */
export function featureForPost(type: unknown, groupId?: unknown): FeatureKey {
  if (groupId) return "groups";
  return type === "wave" || type === "reel" ? "waves" : "home";
}

/* ------------------------------------------------------------------ defaults */

export const GLOBAL_DEFAULTS = {
  enabled: true,
  purchasesEnabled: true,
  sendingEnabled: true,
  receivingEnabled: true,
  monetizationEnabled: true,
  payoutRequestsEnabled: true,
  animationsEnabled: true,
  /** Accounts created on/after this date must opt in to receiving gifts. Set once at first start. */
  optInSince: null as Date | null,
  /** Days before a gift's earnings can be paid out (refund / fraud window). */
  holdDays: 7,
  /** A gift worth at least this many coins needs a second confirmation. */
  highValueCoins: 1000,
  maxQuantity: 99,
  /** Platform-wide caps (coins). null = no cap. Personal limits can only be lower. */
  dailyCoinsMax: null as number | null,
  weeklyCoinsMax: null as number | null,
  monthlyCoinsMax: null as number | null,
  maxGiftCoins: null as number | null,
  /** Accounts without a date of birth: "allow" keeps today's behaviour; "block" requires one. */
  unknownAge: "allow" as "allow" | "block",
  /** Countries (ISO-2) where gifting is not offered. */
  blockedCountries: [] as string[],
};
export type GlobalConfig = typeof GLOBAL_DEFAULTS;

export const PREF_DEFAULTS = {
  receiving: false,
  sending: true,
  features: {} as Partial<Record<FeatureKey, boolean>>,
  audience: "everyone" as Audience,
  blockedSenders: [] as string[],
  showTotals: false,
  showSenders: true,
  showLeaderboard: false,
  animations: true,
  sounds: true,
  notifications: true,
  dailyLimit: null as number | null,
  weeklyLimit: null as number | null,
  monthlyLimit: null as number | null,
  maxGiftCoins: null as number | null,
  confirmGifts: true,
  pausedUntil: null as Date | null,
};
export type UserPrefs = typeof PREF_DEFAULTS;

/**
 * Receiving is opt-in for new accounts. People who joined before the opt-in
 * date keep receiving (today's behaviour) until they change it themselves.
 */
export function receivingDefault(accountCreatedAt: unknown, optInSince: Date | null): boolean {
  if (!optInSince) return true;
  const created = accountCreatedAt ? new Date(accountCreatedAt as string) : null;
  if (!created || Number.isNaN(created.getTime())) return false;
  return created.getTime() < new Date(optInSince).getTime();
}

const posInt = (v: unknown, max = 10_000_000): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n <= max ? n : null;
};

export class GcInputError extends Error {}

/** Clean a preferences update; unknown keys are ignored. */
export function cleanPrefs(input: Lean, current: UserPrefs): UserPrefs {
  const b = input ?? {};
  const out: UserPrefs = { ...current, features: { ...(current.features ?? {}) } };
  for (const k of ["receiving", "sending", "showTotals", "showSenders", "showLeaderboard", "animations", "sounds", "notifications", "confirmGifts"] as const) {
    if (typeof b[k] === "boolean") out[k] = b[k];
  }
  if (b.features && typeof b.features === "object") {
    for (const f of FEATURES) if (typeof b.features[f] === "boolean") out.features[f] = b.features[f];
  }
  if (b.audience !== undefined) {
    if (!(AUDIENCES as readonly string[]).includes(b.audience)) throw new GcInputError("Choose who can send you gifts.");
    out.audience = b.audience;
  }
  for (const k of ["dailyLimit", "weeklyLimit", "monthlyLimit", "maxGiftCoins"] as const) {
    if (k in b) {
      if (b[k] === null || b[k] === "") out[k] = null;
      else {
        const n = posInt(b[k]);
        if (n === null) throw new GcInputError("Limits must be whole numbers of coins greater than zero.");
        out[k] = n;
      }
    }
  }
  if (out.dailyLimit && out.weeklyLimit && out.dailyLimit > out.weeklyLimit) throw new GcInputError("Your daily limit can't be higher than your weekly limit.");
  if (out.weeklyLimit && out.monthlyLimit && out.weeklyLimit > out.monthlyLimit) throw new GcInputError("Your weekly limit can't be higher than your monthly limit.");
  if ("pausedUntil" in b) {
    if (!b.pausedUntil) out.pausedUntil = null;
    else {
      const d = new Date(b.pausedUntil);
      if (Number.isNaN(d.getTime())) throw new GcInputError("Choose a valid date.");
      out.pausedUntil = d;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ eligibility */

export type Reason =
  | "ok"
  | "system_off"
  | "sending_off"
  | "receiving_off"
  | "feature_off"
  | "feature_receive_off"
  | "feature_send_off"
  | "sign_in"
  | "self"
  | "sender_inactive"
  | "sender_pref_off"
  | "sender_paused"
  | "sender_restricted"
  | "recipient_inactive"
  | "recipient_pref_off"
  | "recipient_feature_off"
  | "content_off"
  | "content_unavailable"
  | "not_owner"
  | "audience"
  | "blocked"
  | "group_off"
  | "sender_minor"
  | "recipient_minor"
  | "age_unknown"
  | "region"
  | "recipient_restricted"
  | "gift_unavailable"
  | "limit"
  | "balance"
  | "risk";

export const REASON_TEXT: Record<Reason, string> = {
  ok: "",
  system_off: "Gifts aren't available on Fockis right now.",
  sending_off: "Sending gifts is paused on Fockis right now.",
  receiving_off: "Receiving gifts is paused on Fockis right now.",
  feature_off: "Gifts aren't available here.",
  feature_receive_off: "Gifts aren't available here.",
  feature_send_off: "Gifts aren't available here.",
  sign_in: "Sign in to send gifts.",
  self: "You can't send a gift to yourself.",
  sender_inactive: "Your account can't send gifts.",
  sender_pref_off: "Sending gifts is turned off in your Gifts & Coins settings.",
  sender_paused: "You paused gift spending in your Gifts & Coins settings.",
  sender_restricted: "Sending gifts is restricted on your account. Contact Fockis Support.",
  recipient_inactive: "This person can't receive gifts.",
  recipient_pref_off: "This person isn't accepting gifts.",
  recipient_feature_off: "This person isn't accepting gifts here.",
  content_off: "Gifts are turned off for this content.",
  content_unavailable: "This content isn't available.",
  not_owner: "Gifts go to the person who posted this.",
  audience: "This person only accepts gifts from certain people.",
  blocked: "You can't send gifts to this person.",
  group_off: "Gifts aren't allowed in this group.",
  sender_minor: "Gifting is available to members 18 and older.",
  recipient_minor: "This person can't receive gifts.",
  age_unknown: "Add your date of birth in Settings to use gifts.",
  region: "Gifts aren't available in your country yet.",
  recipient_restricted: "This person can't receive gifts right now.",
  gift_unavailable: "This gift isn't available. Choose another gift.",
  limit: "This gift is over your spending limit.",
  balance: "Insufficient coin balance.",
  risk: "This gift can't be sent right now. Contact Fockis Support if this continues.",
};

export interface Facts {
  global: GlobalConfig;
  feature: { key: FeatureKey; sendEnabled: boolean; receiveEnabled: boolean; blockedCountries: string[] };
  sender: null | {
    id: string;
    active: boolean;
    ageGroup: string;
    country: string;
    prefs: UserPrefs;
    restriction: { sendBlocked?: boolean } | null;
  };
  recipient: {
    id: string;
    active: boolean;
    ageGroup: string;
    country: string;
    prefs: UserPrefs;
    restriction: { receiveBlocked?: boolean; monetizationSuspended?: boolean } | null;
  };
  content: null | { exists: boolean; ownerId: string; mode: ContentMode; groupAllows?: boolean };
  relation: { blocked: boolean; follows: boolean; friends: boolean };
  /** Only when committing: */
  spend?: { totalCoins: number; giftActive: boolean; balance: number; windows: { day: number; week: number; month: number }; riskHold: boolean };
}

/**
 * The permission hierarchy, in order. The first failing rule wins.
 * Administrators can never switch a person's own "off" back on, and a person's
 * "on" never overrides an administrative, age or regional restriction.
 */
export function evaluate(f: Facts): Reason {
  const g = f.global;
  // 1–3: platform, platform send/receive, feature
  if (!g.enabled) return "system_off";
  if (!g.sendingEnabled) return "sending_off";
  // Creator monetization off pauses receiving: gifts never arrive without the creator earning from them.
  if (!g.receivingEnabled || g.monetizationEnabled === false) return "receiving_off";
  if (!f.feature.sendEnabled) return "feature_send_off";
  if (!f.feature.receiveEnabled) return "feature_receive_off";
  // 4–5: sender account and own preferences
  if (!f.sender) return "sign_in";
  if (f.sender.id === f.recipient.id) return "self";
  if (!f.sender.active) return "sender_inactive";
  if (f.sender.restriction?.sendBlocked) return "sender_restricted";
  if (!f.sender.prefs.sending) return "sender_pref_off";
  if (f.sender.prefs.pausedUntil && new Date(f.sender.prefs.pausedUntil).getTime() > Date.now()) return "sender_paused";
  // 6–8: recipient account, master receiving, feature preference
  if (!f.recipient.active) return "recipient_inactive";
  if (f.recipient.restriction?.receiveBlocked || f.recipient.restriction?.monetizationSuspended) return "recipient_restricted";
  if (!f.recipient.prefs.receiving) return "recipient_pref_off";
  if (f.recipient.prefs.features?.[f.feature.key] === false) return "recipient_feature_off";
  // 9–10: content preference, visibility and ownership
  if (f.content) {
    if (!f.content.exists) return "content_unavailable";
    if (f.content.ownerId !== f.recipient.id) return "not_owner";
    if (f.content.mode === "disable") return "content_off";
    if (f.content.groupAllows === false) return "group_off";
  }
  // 11–12: audience, blocks
  if (f.relation.blocked || f.recipient.prefs.blockedSenders?.includes(f.sender.id)) return "blocked";
  const aud = f.recipient.prefs.audience;
  if (aud === "nobody") return "audience";
  if (aud === "followers" && !f.relation.follows && !f.relation.friends) return "audience";
  if (aud === "friends" && !f.relation.friends) return "audience";
  // 14–15: age (minors never take part in financial gifting)
  if (f.sender.ageGroup === "teen" || f.sender.ageGroup === "under_minimum") return "sender_minor";
  if (f.recipient.ageGroup === "teen" || f.recipient.ageGroup === "under_minimum") return "recipient_minor";
  if (g.unknownAge === "block" && f.sender.ageGroup === "unknown") return "age_unknown";
  if (g.unknownAge === "block" && f.recipient.ageGroup === "unknown") return "recipient_minor";
  // 16: regions
  const blocked = new Set([...(g.blockedCountries ?? []), ...(f.feature.blockedCountries ?? [])].map((c) => String(c).toUpperCase()));
  if ((f.sender.country && blocked.has(f.sender.country.toUpperCase())) || (f.recipient.country && blocked.has(f.recipient.country.toUpperCase()))) return "region";
  // 18–21: only when actually sending
  if (f.spend) {
    if (!f.spend.giftActive) return "gift_unavailable";
    if (f.spend.riskHold) return "risk";
    if (overLimit(f.spend.totalCoins, f.spend.windows, f.sender.prefs, g)) return "limit";
    if (f.spend.balance < f.spend.totalCoins) return "balance";
  }
  return "ok";
}

/** Personal limits can only be stricter than the platform's. */
export function overLimit(total: number, w: { day: number; week: number; month: number }, p: UserPrefs, g: GlobalConfig): boolean {
  const min = (...xs: (number | null | undefined)[]) => {
    const v = xs.filter((x): x is number => typeof x === "number" && x > 0);
    return v.length ? Math.min(...v) : null;
  };
  const maxGift = min(p.maxGiftCoins, g.maxGiftCoins);
  const day = min(p.dailyLimit, g.dailyCoinsMax);
  const week = min(p.weeklyLimit, g.weeklyCoinsMax);
  const month = min(p.monthlyLimit, g.monthlyCoinsMax);
  if (maxGift !== null && total > maxGift) return true;
  if (day !== null && w.day + total > day) return true;
  if (week !== null && w.week + total > week) return true;
  if (month !== null && w.month + total > month) return true;
  return false;
}

/** Content preference: "default" follows the account and feature settings. */
export function contentMode(v: unknown): ContentMode {
  return (CONTENT_MODES as readonly string[]).includes(String(v)) ? (v as ContentMode) : "default";
}

/* ------------------------------------------------------------------ money */

export interface CommissionPolicy {
  version: number;
  /** What 100 coins are worth to creators before the share, in cents (100 = $1.00). */
  centsPer100Coins: number;
  /** Creator share in basis points (10000 = 100%). */
  creatorShareBps: number;
  currency: string;
}

/** Preserves today's rate (100 coins = $1, all of it to the creator) until an administrator publishes a new policy. */
export const LEGACY_POLICY: CommissionPolicy = { version: 1, centsPer100Coins: 100, creatorShareBps: 10_000, currency: "usd" };

/**
 * Integer-only split. The creator's cents are rounded down; the remainder of the
 * gross value is the platform's. Nothing is lost or created by rounding.
 */
export function splitCoins(coins: number, p: CommissionPolicy): { grossCents: number; creatorCents: number; platformCents: number } {
  if (!Number.isInteger(coins) || coins <= 0) throw new GcInputError("Invalid coin amount.");
  if (!Number.isInteger(p.centsPer100Coins) || p.centsPer100Coins < 0) throw new GcInputError("Invalid commission policy.");
  if (!Number.isInteger(p.creatorShareBps) || p.creatorShareBps < 0 || p.creatorShareBps > 10_000) throw new GcInputError("Invalid commission policy.");
  const grossCents = Math.floor((coins * p.centsPer100Coins) / 100);
  const creatorCents = Math.floor((grossCents * p.creatorShareBps) / 10_000);
  return { grossCents, creatorCents, platformCents: grossCents - creatorCents };
}

export function cleanPolicy(b: Lean, nextVersion: number): CommissionPolicy {
  const c = Number(b?.centsPer100Coins);
  const s = Number(b?.creatorShareBps);
  if (!Number.isInteger(c) || c < 0 || c > 100_000) throw new GcInputError("Value per 100 coins must be a whole number of cents.");
  if (!Number.isInteger(s) || s < 0 || s > 10_000) throw new GcInputError("Creator share must be between 0% and 100% (0–10000 basis points).");
  return { version: nextVersion, centsPer100Coins: c, creatorShareBps: s, currency: "usd" };
}

/* ------------------------------------------------------------------ catalog & packages */

export const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/;

export function cleanGift(b: Lean, partial = false): Lean {
  const d = b ?? {};
  const out: Lean = {};
  const str = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, max);
  if (!partial || d.name !== undefined) {
    out.name = str(d.name, 40);
    if (out.name.length < 2) throw new GcInputError("Enter the gift name.");
  }
  if (!partial || d.key !== undefined) {
    out.key = str(d.key, 50).toLowerCase();
    if (!SLUG.test(out.key)) throw new GcInputError("Identifier: lowercase letters, numbers and hyphens.");
  }
  if (!partial || d.coinPrice !== undefined) {
    out.coinPrice = posInt(d.coinPrice, 1_000_000);
    if (out.coinPrice === null) throw new GcInputError("Coin cost must be a whole number from 1 to 1,000,000.");
  }
  if (d.description !== undefined) out.description = str(d.description, 200) || "Fockis gift";
  if (d.emoji !== undefined) out.emoji = str(d.emoji, 8);
  if (d.categoryKey !== undefined) out.categoryKey = str(d.categoryKey, 50).toLowerCase();
  if (d.features !== undefined) out.features = (Array.isArray(d.features) ? d.features : []).filter((x: string) => (FEATURES as readonly string[]).includes(x));
  if (d.countries !== undefined) out.countries = (Array.isArray(d.countries) ? d.countries : []).map((c: string) => String(c).toUpperCase()).filter((c: string) => /^[A-Z]{2}$/.test(c)).slice(0, 250);
  for (const k of ["startsAt", "endsAt"]) {
    if (d[k] !== undefined) {
      if (!d[k]) out[k] = null;
      else {
        const t = new Date(d[k]);
        if (Number.isNaN(t.getTime())) throw new GcInputError("Choose valid dates.");
        out[k] = t;
      }
    }
  }
  if (out.startsAt && out.endsAt && out.startsAt > out.endsAt) throw new GcInputError("The end date must be after the start date.");
  if (d.order !== undefined) out.order = Number.isInteger(Number(d.order)) ? Number(d.order) : 0;
  if (d.status !== undefined) {
    if (!["active", "inactive", "archived"].includes(d.status)) throw new GcInputError("Choose a status.");
    out.status = d.status;
    out.isActive = d.status === "active";
  }
  return out;
}

/** Is a catalog gift offered for this feature/country right now? */
export function giftOffered(g: Lean, feature: FeatureKey | null, country: string, now = new Date()): boolean {
  const status = g.status ?? (g.isActive === false ? "inactive" : "active");
  if (status !== "active" || g.isActive === false) return false;
  if (g.startsAt && new Date(g.startsAt) > now) return false;
  if (g.endsAt && new Date(g.endsAt) < now) return false;
  if (feature && Array.isArray(g.features) && g.features.length && !g.features.includes(feature)) return false;
  if (country && Array.isArray(g.countries) && g.countries.length && !g.countries.includes(country.toUpperCase())) return false;
  return true;
}

export function cleanPackage(b: Lean, partial = false): Lean {
  const d = b ?? {};
  const out: Lean = {};
  const str = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, max);
  if (!partial || d.key !== undefined) {
    out.key = str(d.key, 50).toLowerCase();
    if (!SLUG.test(out.key)) throw new GcInputError("Identifier: lowercase letters, numbers and hyphens.");
  }
  if (!partial || d.name !== undefined) {
    out.name = str(d.name, 40);
    if (out.name.length < 2) throw new GcInputError("Enter the package name.");
  }
  if (!partial || d.coins !== undefined) {
    out.coins = posInt(d.coins, 1_000_000);
    if (out.coins === null) throw new GcInputError("Base coins must be a whole number from 1 to 1,000,000.");
  }
  if (!partial || d.bonus !== undefined) {
    const n = Number(d.bonus ?? 0);
    if (!Number.isInteger(n) || n < 0 || n > 1_000_000) throw new GcInputError("Bonus coins must be a whole number (0 or more).");
    out.bonus = n;
  }
  if (!partial || d.priceCents !== undefined) {
    const n = Number(d.priceCents);
    if (!Number.isInteger(n) || n < 50 || n > 100_000_00) throw new GcInputError("Price must be at least $0.50, in cents.");
    out.priceCents = n;
  }
  if (d.currency !== undefined) {
    out.currency = str(d.currency, 3).toLowerCase();
    if (!/^[a-z]{3}$/.test(out.currency)) throw new GcInputError("Currency must be a 3-letter code.");
  }
  if (d.platforms !== undefined) out.platforms = (Array.isArray(d.platforms) ? d.platforms : []).filter((x: string) => ["web", "ios", "android"].includes(x));
  if (d.countries !== undefined) out.countries = (Array.isArray(d.countries) ? d.countries : []).map((c: string) => String(c).toUpperCase()).filter((c: string) => /^[A-Z]{2}$/.test(c));
  for (const k of ["appleProductId", "googleProductId"]) if (d[k] !== undefined) out[k] = str(d[k], 120);
  for (const k of ["startsAt", "endsAt"]) {
    if (d[k] !== undefined) {
      if (!d[k]) out[k] = null;
      else {
        const t = new Date(d[k]);
        if (Number.isNaN(t.getTime())) throw new GcInputError("Choose valid dates.");
        out[k] = t;
      }
    }
  }
  if (d.order !== undefined) out.order = Number.isInteger(Number(d.order)) ? Number(d.order) : 0;
  if (d.popular !== undefined) out.popular = d.popular === true;
  if (d.status !== undefined) {
    if (!["active", "inactive", "archived"].includes(d.status)) throw new GcInputError("Choose a status.");
    out.status = d.status;
  }
  return out;
}

export function packageOffered(p: Lean, platform: "web" | "ios" | "android", country: string, now = new Date()): boolean {
  if (p.status !== "active") return false;
  if (p.startsAt && new Date(p.startsAt) > now) return false;
  if (p.endsAt && new Date(p.endsAt) < now) return false;
  if (Array.isArray(p.platforms) && p.platforms.length && !p.platforms.includes(platform)) return false;
  if (country && Array.isArray(p.countries) && p.countries.length && !p.countries.includes(country.toUpperCase())) return false;
  return true;
}

/** Public shape of a package (never includes internal notes). */
export function packageView(p: Lean) {
  return {
    id: p.key,
    name: p.name,
    coins: p.coins,
    bonus: p.bonus ?? 0,
    totalCoins: p.coins + (p.bonus ?? 0),
    priceCents: p.priceCents,
    price: p.priceCents / 100,
    currency: (p.currency ?? "usd").toUpperCase(),
    popular: p.popular === true,
  };
}

/* ------------------------------------------------------------------ periods & references */

export function windowStarts(now = new Date()) {
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  const week = new Date(day);
  week.setUTCDate(week.getUTCDate() - ((week.getUTCDay() + 6) % 7)); // Monday
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  return { day, week, month };
}

export function periodStart(days: number, now = new Date()) {
  const d = Math.min(Math.max(Math.floor(days) || 30, 1), 366);
  return new Date(now.getTime() - d * 86_400_000);
}

/** Human-readable, unguessable reference like GFT-8K2M9Q4X. */
export function reference(prefix: string, random: () => number = Math.random) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 10; i++) s += alphabet[Math.floor(random() * alphabet.length)];
  return `${prefix}-${s}`;
}

export const IDEMPOTENCY = /^[A-Za-z0-9_-]{8,80}$/;

export function csvCell(v: unknown) {
  const s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  // Prevent spreadsheet formula injection.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
