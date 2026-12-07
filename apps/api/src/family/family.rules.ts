/**
 * Family & Parental Management — pure rules (no database).
 *
 * A guardian can only tighten access for a supervised teen. Nothing here can
 * loosen the mandatory teen protections, and safety, security, support,
 * policy and reporting routes are never mapped to a feature, so they can't
 * be blocked.
 */
import { createHash, randomBytes } from "crypto";

export const FAMILY_FEATURES = [
  { key: "feed", prefixes: ["feed", "posts", "comments", "reposts", "stories", "post-media"] },
  { key: "waves", prefixes: ["waves"] },
  { key: "live", prefixes: ["live", "organizations/:organizationId/live"] },
  { key: "meetings", prefixes: ["meetings", "calls"] },
  { key: "messages", prefixes: ["messages"] },
  { key: "groups", prefixes: ["groups"] },
  { key: "events", prefixes: ["events"] },
  { key: "marketplace", prefixes: ["fockis-shop", "stores", "seller", "marketplace", "store-dashboard", "inventory", "returns", "realestate", "travel"] },
  { key: "news", prefixes: ["news"] },
  { key: "organizations", prefixes: ["organizations"] },
  { key: "academy", prefixes: ["academy"] },
  { key: "careers", prefixes: ["careers", "employer"] },
  { key: "website_studio", prefixes: ["website-studio"] },
  { key: "payments", prefixes: ["payments", "wallet", "gifts", "content-monetization", "earnings", "payouts"] },
  { key: "subscriptions", prefixes: ["subscriptions"] },
] as const;

export type FamilyFeature = (typeof FAMILY_FEATURES)[number]["key"];
export const FEATURE_KEYS = FAMILY_FEATURES.map((f) => f.key) as FamilyFeature[];

/** Web routes for the same features, so the app can show a clear "restricted" page. "=" means exact path. */
export const FEATURE_WEB_PATHS: Record<FamilyFeature, string[]> = {
  feed: ["=/", "/feed"],
  waves: ["/waves"],
  live: ["/live", "/my-live"],
  meetings: ["/meetings"],
  messages: ["/messages"],
  groups: ["/groups"],
  events: ["/events"],
  marketplace: ["/shop", "/orders", "/realestate", "/travel"],
  news: ["/news"],
  organizations: ["/organizations", "/church"],
  academy: ["/academy"],
  careers: ["/careers", "/employer"],
  website_studio: ["/website-studio"],
  payments: ["/wallet", "/payments", "/checkout"],
  subscriptions: ["/subscriptions"],
};

/** Allowed | Restricted | Requires approval. "Temporarily allowed" is derived from an approved request. */
export const RESTRICTION_STATES = ["allowed", "restricted", "requires_approval"] as const;
export type RestrictionState = (typeof RESTRICTION_STATES)[number];
export type EffectiveState = RestrictionState | "temporarily_allowed";

export const RELATIONSHIPS = ["parent", "legal_guardian", "other_guardian"] as const;
export type Relationship = (typeof RELATIONSHIPS)[number];

export const LINK_STATUSES = ["pending", "active", "suspended", "revoked", "declined", "expired", "cancelled", "ended_adulthood"] as const;
export type LinkStatus = (typeof LINK_STATUSES)[number];
export const OPEN_LINK = ["pending", "active", "suspended"] as const;

export const REQUEST_TYPES = ["feature_access", "restriction_review", "safety_help"] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];

export const APPROVAL_DURATIONS = { "1h": 3_600_000, "1d": 86_400_000, "7d": 7 * 86_400_000, always: 0 } as const;
export type ApprovalDuration = keyof typeof APPROVAL_DURATIONS;

export const INVITE_TTL_MS = 7 * 86_400_000;
export const REQUEST_TTL_MS = 7 * 86_400_000;
export const MAX_ACTIVE_GUARDIANS = 4;
export const MAX_TEENS_PER_GUARDIAN = 10;

export type Grant = { feature: string; until: Date | string };
export type LinkRules = { status: string; restrictions?: Record<string, string> | null; grants?: Grant[] | null };

/** Feature for a controller path ("organizations/:organizationId/live" → live). Longest prefix wins. */
export function featureForPath(controllerPath: string): FamilyFeature | null {
  const path = String(controllerPath || "").replace(/^\/+|\/+$/g, "");
  if (!path) return null;
  let best: { key: FamilyFeature; len: number } | null = null;
  for (const f of FAMILY_FEATURES) {
    for (const p of f.prefixes) {
      if ((path === p || path.startsWith(`${p}/`)) && (!best || p.length > best.len)) best = { key: f.key, len: p.length };
    }
  }
  return best?.key ?? null;
}

/** Feature for a web path, for the app's route gate. */
export function featureForWebPath(pathname: string): FamilyFeature | null {
  const path = String(pathname || "").split(/[?#]/)[0];
  for (const key of FEATURE_KEYS) {
    const hit = FEATURE_WEB_PATHS[key].some((p) => (p.startsWith("=") ? path === p.slice(1) : path === p || path.startsWith(`${p}/`)));
    if (hit) return key;
  }
  return null;
}

export function cleanRestrictions(input: unknown): Record<FamilyFeature, RestrictionState> {
  const out = {} as Record<FamilyFeature, RestrictionState>;
  const src = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  for (const key of FEATURE_KEYS) {
    const v = String(src[key] ?? "allowed");
    out[key] = (RESTRICTION_STATES as readonly string[]).includes(v) ? (v as RestrictionState) : "allowed";
  }
  return out;
}

function activeGrant(grants: Grant[] | null | undefined, feature: string, now: Date) {
  return (grants ?? []).some((g) => g.feature === feature && new Date(g.until).getTime() > now.getTime());
}

/**
 * Effective access for one teen across all active guardian links: the most
 * restrictive guardian setting wins; an approved temporary grant from that
 * same guardian lifts it until it ends.
 */
export function effectiveAccess(links: LinkRules[], now: Date = new Date()): Record<FamilyFeature, EffectiveState> {
  const out = {} as Record<FamilyFeature, EffectiveState>;
  const rank: Record<EffectiveState, number> = { allowed: 0, temporarily_allowed: 1, requires_approval: 2, restricted: 3 };
  for (const key of FEATURE_KEYS) {
    let state: EffectiveState = "allowed";
    for (const link of links) {
      if (link.status !== "active") continue;
      const set = cleanRestrictions(link.restrictions)[key];
      const s: EffectiveState = set === "allowed" ? "allowed" : activeGrant(link.grants, key, now) ? "temporarily_allowed" : set;
      if (rank[s] > rank[state]) state = s;
    }
    out[key] = state;
  }
  return out;
}

export function isBlocked(state: EffectiveState | undefined) {
  return state === "restricted" || state === "requires_approval";
}

/** Invitation tokens: 32 random bytes; only the SHA-256 hash is stored. */
export function newInviteToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string) {
  return createHash("sha256").update(String(token)).digest("hex");
}

/** Email, or a username with or without "@". */
export function parseIdentifier(raw: unknown): { kind: "email" | "username"; value: string } | null {
  const v = String(raw ?? "").trim().toLowerCase();
  if (!v || v.length > 254) return null;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return { kind: "email", value: v };
  const u = v.replace(/^@/, "");
  return /^[a-z0-9._]{3,30}$/.test(u) ? { kind: "username", value: u } : null;
}

/** "j•••@gmail.com" — enough for the guardian to recognise the address. */
export function maskIdentifier(raw: string) {
  const v = String(raw ?? "");
  const at = v.indexOf("@");
  if (at > 0) return `${v[0]}•••${v.slice(at)}`;
  return v.length > 2 ? `@${v.slice(0, 2)}•••` : "@•••";
}
