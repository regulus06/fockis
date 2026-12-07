/**
 * Fockis Meeting participant capacity — one set of rules for the API, the
 * admission checks, LiveKit and the forms.
 *
 * Counting rules
 * --------------
 * - `maxParticipants` is the TOTAL number of people in the room at the same
 *   time, and the host is one of them. 10 = host + 9 others.
 * - Co-hosts and invited guests count like any other person once they are
 *   connected (admitted and not left).
 * - Invitations do not hold a seat: only connected people do.
 * - People in the waiting room do not hold a seat until the host admits them.
 * - One person = one seat. Each user has a single participant record per
 *   meeting and a fixed LiveKit identity, so reconnecting or opening a second
 *   tab never takes a second seat.
 * - Leaving (leftAt set) frees the seat.
 * - The host can always enter their own meeting.
 *
 * Limits
 * ------
 * - Minimum 2 (a meeting with only the host is not a meeting).
 * - MEETING_MAX_PARTICIPANTS (optional env): infrastructure ceiling for every
 *   meeting. Unset = no platform ceiling.
 * - Plan limit (optional): "Fockis Meeting participants per meeting" in the
 *   existing plan entitlements (App Admin Center → Personal Workspace →
 *   Plans / default limits / per-user overrides). Unset = no plan limit.
 * - Limits are checked when a capacity is chosen (create / edit). A saved
 *   meeting keeps its capacity if the owner's plan changes later; nothing is
 *   lowered or raised silently.
 */

export const CAPACITY_MIN = 2;
/** Absolute sanity ceiling so a typo cannot create a 10-million-seat room. */
export const CAPACITY_ABSOLUTE_MAX = 10000;

export const MEETING_FULL_MESSAGE = "This meeting has reached its maximum participant capacity. Please try again later or contact the host.";

export type CapacityLimitSource = "plan" | "infrastructure" | null;

export interface CapacityPolicy {
  min: number;
  /** Highest capacity this user may choose, or null when there is no limit. */
  max: number | null;
  source: CapacityLimitSource;
  hostIncluded: true;
  /** Shown next to the field. */
  note: string;
}

/** Resolves the plan limit for a user (null = no limit). Registered by the plan system. */
type PlanLimitResolver = (userId: string) => Promise<number | null>;
let planLimitResolver: PlanLimitResolver | null = null;

export function registerPlanCapacityResolver(fn: PlanLimitResolver | null): void {
  planLimitResolver = fn;
}

export function infrastructureLimit(env: NodeJS.ProcessEnv = process.env): number | null {
  const raw = String(env.MEETING_MAX_PARTICIPANTS ?? "").trim();
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < CAPACITY_MIN) return null;
  return Math.min(n, CAPACITY_ABSOLUTE_MAX);
}

export function limitMessage(max: number, source: CapacityLimitSource): string {
  if (source === "plan") return `Your current subscription allows up to ${max} participants per meeting. Please select a smaller capacity or upgrade your plan.`;
  return `Fockis Meeting currently allows up to ${max} participants per meeting. Please select a smaller capacity.`;
}

export async function capacityPolicy(userId: string, env: NodeJS.ProcessEnv = process.env): Promise<CapacityPolicy> {
  const infra = infrastructureLimit(env);
  let plan: number | null = null;
  if (planLimitResolver) {
    try {
      const v = await planLimitResolver(userId);
      plan = v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.max(CAPACITY_MIN, Math.floor(Number(v)));
    } catch {
      plan = null;
    }
  }
  let max: number | null = null;
  let source: CapacityLimitSource = null;
  if (plan !== null && (infra === null || plan <= infra)) {
    max = plan;
    source = "plan";
  } else if (infra !== null) {
    max = infra;
    source = "infrastructure";
  }
  const note = max === null ? "The host is included in this number." : `You can choose up to ${max} participants. The host is included in this number.`;
  return { min: CAPACITY_MIN, max, source, hostIncluded: true, note };
}

export type CapacityParse = { ok: true; value: number } | { ok: false; error: string };

/** Strict parse of a requested capacity (number or numeric string). */
export function parseCapacity(value: unknown): CapacityParse {
  if (value === undefined || value === null || value === "") return { ok: false, error: "Enter the maximum number of participants." };
  if (typeof value === "boolean" || Array.isArray(value) || typeof value === "object") return { ok: false, error: "Maximum participants must be a whole number." };
  const s = String(value).trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return { ok: false, error: "Maximum participants must be a whole number." };
  const n = Number(s);
  if (!Number.isInteger(n)) return { ok: false, error: "Maximum participants must be a whole number." };
  if (n < CAPACITY_MIN) return { ok: false, error: `A meeting needs at least ${CAPACITY_MIN} participants (you and one other person).` };
  if (n > CAPACITY_ABSOLUTE_MAX) return { ok: false, error: `Maximum participants cannot be more than ${CAPACITY_ABSOLUTE_MAX}.` };
  return { ok: true, value: n };
}

/** Error text when `value` is not allowed under `policy`, otherwise null. */
export function capacityError(value: unknown, policy: CapacityPolicy): string | null {
  const p = parseCapacity(value);
  if (!p.ok) return p.error;
  if (policy.max !== null && p.value > policy.max) return limitMessage(policy.max, policy.source);
  return null;
}

export interface SeatSummary {
  maxParticipants: number | null;
  connected: number;
  available: number | null;
  hostIncluded: true;
}

export function seatSummary(maxParticipants: number | null | undefined, connected: number): SeatSummary {
  const max = typeof maxParticipants === "number" && Number.isFinite(maxParticipants) ? maxParticipants : null;
  return { maxParticipants: max, connected, available: max === null ? null : Math.max(0, max - connected), hostIncluded: true };
}

/**
 * Who keeps a seat when more people are connected than the capacity allows
 * (two people admitted at the same moment). The host always stays; the others
 * keep their seats in the order they joined.
 */
export function seatHolders<T extends { id: string; isHost: boolean; joinedAt: number }>(connected: T[], max: number): Set<string> {
  const hosts = connected.filter((c) => c.isHost);
  const others = connected.filter((c) => !c.isHost).sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id));
  const keep = new Set(hosts.map((h) => h.id));
  for (const o of others) {
    if (keep.size >= max) break;
    keep.add(o.id);
  }
  return keep;
}
