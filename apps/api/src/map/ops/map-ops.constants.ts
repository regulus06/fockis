/* ============================================================================
   FOCKIS MAPS — feature availability and road / map reports (rules only).
============================================================================ */

/** Features the Super Admin switches on or off per country and region. */
export const MAP_FEATURES = [
  "map",
  "navigation",
  "digital_addresses",
  "place_contributions",
  "business_discovery",
  "road_reports",
  "offline_maps",
  "public_transport",
  "delivery",
  "courier_registration",
  "payment_methods",
] as const;
export type MapFeature = (typeof MAP_FEATURES)[number];

export const FEATURE_LABEL: Record<MapFeature, string> = {
  map: "Map access",
  navigation: "Navigation",
  digital_addresses: "Digital addresses",
  place_contributions: "Place contributions",
  business_discovery: "Business discovery",
  road_reports: "Road & map reports",
  offline_maps: "Offline maps",
  public_transport: "Public transportation",
  delivery: "Delivery services",
  courier_registration: "Courier registration",
  payment_methods: "Online payment methods (Stripe, MonCash, NatCash)",
};

/**
 * Features that exist in this code base. The others can only be set to
 * "disabled" or "internal" (testing) until they are built — so nothing
 * unfinished can be presented to the public as working.
 */
export const IMPLEMENTED: ReadonlySet<MapFeature> = new Set<MapFeature>(["map", "navigation", "digital_addresses", "place_contributions", "business_discovery", "road_reports", "delivery", "courier_registration"]);

/** Built, but never on by default: the Super Admin turns them on area by area. */
export const OFF_BY_DEFAULT: ReadonlySet<MapFeature> = new Set<MapFeature>(["delivery", "courier_registration"]);

export const STAGES = ["disabled", "internal", "beta", "public", "suspended"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = {
  disabled: "Disabled",
  internal: "Internal testing",
  beta: "Beta",
  public: "Publicly available",
  suspended: "Temporarily suspended",
};

/** Without a setting: what was already live stays live; unbuilt features stay off. */
export function defaultStage(f: MapFeature): Stage {
  return IMPLEMENTED.has(f) && !OFF_BY_DEFAULT.has(f) ? "public" : "disabled";
}

/** Haiti's ten departments (official names; communes are entered as text, never invented). */
export const HAITI_DEPARTMENTS = ["Ouest", "Nord", "Nord-Est", "Nord-Ouest", "Artibonite", "Centre", "Sud", "Sud-Est", "Grand'Anse", "Nippes"] as const;

/* ------------------------------------------------------------ road reports */

export const REPORT_CATEGORIES = [
  "missing_road",
  "incorrect_street_name",
  "incorrect_location",
  "blocked_road",
  "road_construction",
  "damaged_road",
  "flooded_road",
  "closed_bridge",
  "accident",
  "traffic_congestion",
  "incorrect_directions",
  "other",
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export const REPORT_LABEL: Record<ReportCategory, string> = {
  missing_road: "Missing road",
  incorrect_street_name: "Incorrect street name",
  incorrect_location: "Incorrect location",
  blocked_road: "Blocked road",
  road_construction: "Road construction",
  damaged_road: "Damaged road",
  flooded_road: "Flooded road",
  closed_bridge: "Closed bridge",
  accident: "Accident",
  traffic_congestion: "Traffic congestion",
  incorrect_directions: "Incorrect directions",
  other: "Other problem",
};

/**
 * Road conditions are temporary: they expire unless someone confirms or a
 * reviewer extends them. Map corrections (missing road, wrong name…) stay
 * until a reviewer resolves them.
 */
export const DEFAULT_LIFETIME_HOURS: Partial<Record<ReportCategory, number>> = {
  accident: 6,
  traffic_congestion: 3,
  blocked_road: 24,
  flooded_road: 48,
  closed_bridge: 7 * 24,
  damaged_road: 30 * 24,
  road_construction: 30 * 24,
};
export const MAX_LIFETIME_HOURS = 90 * 24;
export const isCondition = (c: ReportCategory) => DEFAULT_LIFETIME_HOURS[c] !== undefined;

export const REPORT_STATUSES = ["reported", "under_review", "verified", "resolved", "expired", "rejected"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export const REPORT_STATUS_LABEL: Record<ReportStatus, string> = {
  reported: "Community reported",
  under_review: "Under review",
  verified: "Verified",
  resolved: "Resolved",
  expired: "Expired",
  rejected: "Not confirmed",
};
export const ACTIVE_REPORT: ReportStatus[] = ["reported", "under_review", "verified"];

export const REPORTS_PER_DAY = 10;
/** Same person, same problem, this close and this recent = the same report. */
export const OWN_DUPLICATE_M = 100;
export const OWN_DUPLICATE_HOURS = 6;
/** Someone else's active report of the same problem this close: confirm it instead of adding another. */
export const MERGE_M = 150;
/** Community reports marked "no longer there" by this many people (more than confirmations) close themselves. */
export const GONE_VOTES_TO_CLOSE = 3;
