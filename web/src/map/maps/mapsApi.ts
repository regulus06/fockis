import { FOCKIS_API_URL } from "../../config/fockisConfig";

/* ============================================================================
   FOCKIS MAPS — API CLIENT
   Map providers are reached through the Fockis API (keys stay on the server),
   except tiles, which MapLibre loads with the browser-safe style URLs.
============================================================================ */

export const API_BASE = (import.meta.env.VITE_API_URL || FOCKIS_API_URL).replace(/\/+$/, "");

export function authToken(): string | null {
  for (const key of ["access_token", "accessToken", "token", "jwt", "authToken", "fockis_token"]) {
    const v = localStorage.getItem(key);
    if (v) return v;
  }
  return null;
}

export class MapsApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  const token = authToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(init.json);
  }
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers, body });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const raw = data && typeof data === "object" ? data.message : data;
    throw new MapsApiError(Array.isArray(raw) ? raw.join(", ") : String(raw || `Request failed (${res.status})`), res.status);
  }
  return data as T;
}

/* ---------------------------------------------------------------- types */

export type TravelMode = "driving" | "motorcycle" | "walking" | "bicycle";
export type LocationKind = "home" | "work" | "saved" | "family" | "business";

export interface MapsConfig {
  provider: "maptiler" | "openfreemap";
  styles: { streets: string; satellite: string | null; terrain: string | null };
  /** Esri World Imagery tiles, drawn under the street labels. Null when styles.satellite is used. */
  satelliteRaster?: { tiles: string[]; tileSize: number; maxzoom: number; attribution: string } | null;
  satelliteProvider?: "esri" | "maptiler" | null;
  satellite: boolean;
  terrain: boolean;
  traffic: boolean;
  streetView: boolean;
  routing: { provider: string; modes: TravelMode[]; testServer: boolean };
  geocoder: string;
  defaultCenter: { lat: number; lon: number; zoom: number };
  attribution: string;
}

export interface PlaceResult {
  id: string;
  kind: "saved" | "business" | "place" | "public";
  name: string;
  address: string;
  lat: number;
  lon: number;
  category?: string;
  source: string;
  logoUrl?: string;
  approximate?: boolean;
}

export interface ReverseResult {
  name: string;
  address: string;
  country: string;
  countryCode: string;
  department: string;
  commune: string;
  neighborhood: string;
  locality: string;
  source: string;
}

export interface Landmark {
  name: string;
  relation: "near" | "next_to" | "across_from" | "behind" | "after" | "before";
}

export interface Footprint {
  type: "Polygon";
  coordinates: number[][][];
}

export interface SavedLocation {
  id: string;
  kind: LocationKind;
  label: string;
  smartAddressId: string;
  plusCode: string;
  latitude: number;
  longitude: number;
  accuracyM: number;
  captureMethod: "gps" | "pin" | "search" | "building";
  building: { source: "osm" | "pin"; osmId?: string; footprint?: Footprint | null };
  country: string;
  countryCode: string;
  department: string;
  commune: string;
  communalSection: string;
  neighborhood: string;
  locality: string;
  streetAddress: string;
  landmarks: Landmark[];
  directions: string;
  isDefault: boolean;
  /** Review by Fockis staff. New addresses start "pending". */
  verification?: AddressVerification;
  shared: boolean;
  shareExpiresAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/* ---------------------------------------------------------------- flights */

export interface FlightAirport {
  iata: string;
  name: string;
  city: string;
  countryCode: string;
  lat: number;
  lon: number;
  large: boolean;
  /** Straight-line distance from the start / destination. */
  distanceM: number;
}

export interface GroundLeg {
  distanceM: number;
  durationS: number;
  summary: string;
  geometry: { type: "LineString"; coordinates: Array<[number, number]> };
}

export interface FlightPlan {
  mode: "flight";
  departure: FlightAirport;
  arrival: FlightAirport;
  departureOptions: FlightAirport[];
  arrivalOptions: FlightAirport[];
  flightDistanceM: number;
  /** Estimate for a non-stop flight, not a schedule. */
  estimatedFlightS: number;
  international: boolean;
  toAirport: GroundLeg | null;
  fromAirport: GroundLeg | null;
  arc: { type: "LineString"; coordinates: Array<[number, number]> };
  searchUrl: string;
  source: string;
  warnings: string[];
}

export type VerificationStatus = "pending" | "verified" | "needs_info" | "rejected";

export interface AddressVerification {
  status: VerificationStatus;
  /** Message from the reviewer (why rejected, what's missing). */
  note: string;
  requestedAt: string | null;
  reviewedAt: string | null;
}

export type SaveLocationInput = Partial<Omit<SavedLocation, "id" | "smartAddressId" | "plusCode" | "shared" | "shareExpiresAt" | "createdAt" | "updatedAt" | "verification">> & {
  label: string;
  latitude: number;
  longitude: number;
};

export interface RouteStep {
  type: string;
  modifier: string;
  instruction: string;
  verbalInstruction: string;
  verbalAlert: string;
  distanceM: number;
  durationS: number;
  streetNames: string[];
  location: [number, number];
  beginIndex: number;
  endIndex: number;
}

export interface PlannedRoute {
  distanceM: number;
  durationS: number;
  summary: string;
  geometry: { type: "LineString"; coordinates: Array<[number, number]> };
  steps: RouteStep[];
  hasTolls: boolean;
  hasFerry: boolean;
}

export interface RoutePlan {
  mode: TravelMode;
  provider: string;
  routes: PlannedRoute[];
  warnings: string[];
}

export interface SavedRoute {
  id: string;
  name: string;
  origin: { label: string; lat: number; lon: number };
  destination: { label: string; lat: number; lon: number };
  mode: TravelMode;
  distanceM: number;
  durationS: number;
  summary: string;
  createdAt: string | null;
}

export interface SharedPlace {
  label: string;
  kind: LocationKind;
  smartAddressId: string;
  plusCode: string;
  latitude: number;
  longitude: number;
  building: SavedLocation["building"];
  department: string;
  commune: string;
  communalSection: string;
  neighborhood: string;
  locality: string;
  streetAddress: string;
  landmarks: Landmark[];
  directions: string;
  expiresAt: string | null;
}

/* ---------------------------------------------------------------- community places */

export const PUBLIC_CATEGORIES = [
  ["restaurant", "Restaurant / food"],
  ["shop", "Shop / store"],
  ["market", "Market"],
  ["hospital", "Hospital / clinic"],
  ["pharmacy", "Pharmacy"],
  ["school", "School / university"],
  ["church", "Church / place of worship"],
  ["bank", "Bank / money transfer"],
  ["hotel", "Hotel / guest house"],
  ["gas", "Gas station"],
  ["transport", "Bus / tap-tap / taxi stop"],
  ["government", "Government office"],
  ["office", "Office / business"],
  ["landmark", "Landmark / monument"],
  ["other", "Other"],
] as const;
export type PublicCategory = (typeof PUBLIC_CATEGORIES)[number][0];
export type PublicPlaceStatus = "pending" | "approved" | "rejected" | "removed";

export interface PublicPlace {
  id: string;
  name: string;
  category: PublicCategory;
  description: string;
  phone: string;
  website: string;
  openingHours: string;
  addressText: string;
  countryCode: string;
  department: string;
  commune: string;
  neighborhood: string;
  latitude: number;
  longitude: number;
  status: PublicPlaceStatus;
  /** Reviewer's message (only for the person who added the place). */
  reviewNote: string;
  submittedAt: string | null;
  reviewedAt: string | null;
  mine: boolean;
}

export type PlaceChangeStatus = "submitted" | "received" | "in_progress" | "applied" | "declined" | "cancelled";
export interface PlaceChangeRequest {
  id: string;
  reference: string;
  placeId: string;
  placeName: string;
  kind: "change" | "remove";
  changes: Record<string, unknown>;
  fields: string;
  message: string;
  status: PlaceChangeStatus;
  statusLabel: string;
  staffNote: string;
  open: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  history: { status: string; label: string; note: string; at: string | null }[];
}

export type SavePublicPlaceInput = Omit<PublicPlace, "id" | "status" | "reviewNote" | "submittedAt" | "reviewedAt" | "mine">;

export const categoryLabel = (c: string) => PUBLIC_CATEGORIES.find(([v]) => v === c)?.[1] ?? "Place";

/* ------------------------------------------------- availability & reports */

export interface FeatureState {
  feature: string;
  label: string;
  stage: "disabled" | "internal" | "beta" | "public" | "suspended";
  stageLabel: string;
  available: boolean;
  beta: boolean;
  message: string;
  source: string;
}

export type ReportCategory =
  | "missing_road"
  | "incorrect_street_name"
  | "incorrect_location"
  | "blocked_road"
  | "road_construction"
  | "damaged_road"
  | "flooded_road"
  | "closed_bridge"
  | "accident"
  | "traffic_congestion"
  | "incorrect_directions"
  | "other";

export interface RoadReport {
  id: string;
  category: ReportCategory;
  label: string;
  description: string;
  roadName: string;
  lat: number;
  lon: number;
  status: "reported" | "under_review" | "verified" | "resolved" | "expired" | "rejected";
  statusLabel: string;
  verified: boolean;
  condition: boolean;
  reportedAt: string | null;
  expiresAt: string | null;
  confirmations: number;
  mine: boolean;
  reviewNote: string;
  confirmedByMe: boolean;
}

/** Same list and wording as the API (the server checks the category again). */
export const REPORT_CATEGORIES: Array<[ReportCategory, string, boolean]> = [
  ["blocked_road", "Blocked road", true],
  ["flooded_road", "Flooded road", true],
  ["damaged_road", "Damaged road", true],
  ["road_construction", "Road construction", true],
  ["closed_bridge", "Closed bridge", true],
  ["accident", "Accident", true],
  ["traffic_congestion", "Traffic congestion", true],
  ["missing_road", "Missing road", false],
  ["incorrect_street_name", "Incorrect street name", false],
  ["incorrect_location", "Incorrect location", false],
  ["incorrect_directions", "Incorrect directions", false],
  ["other", "Other problem", false],
];

/* ----------------------------------------------------------------- delivery */

export interface DeliveryStop {
  lat: number;
  lon: number;
  address?: string;
  fockisId?: string;
  landmark?: string;
  instructions?: string;
  name?: string;
  phone?: string;
}
export interface DeliveryPrice {
  currency: "HTG" | "USD";
  distanceKm: number;
  baseFee: number;
  distanceFee: number;
  vehicleMultiplier: number;
  deliveryFee: number;
  serviceFee: number;
  tax: number;
  discount: number;
  total: number;
  platformCommission: number;
  courierEarnings: number;
}
export interface DeliveryOptions {
  services: { value: string; label: string }[];
  vehicles: { value: string; label: string; maxKg: number }[];
  categories: { value: string; label: string }[];
  prohibited: { value: string; label: string }[];
  payments: { value: string; label: string }[];
  documents: { value: string; label: string }[];
  payoutMethods: string[];
}
export interface DeliveryQuote {
  zone: { id: string; name: string; autoConfirm: boolean; restrictions: string };
  service: string;
  vehicle: string;
  price: DeliveryPrice;
  durationMin: number;
  scheduledFor: string | null;
  payment: "cash";
}
export interface DeliveryOrder {
  id: string;
  reference: string;
  status: string;
  statusLabel: string;
  service: string;
  serviceLabel: string;
  vehicle: string;
  pickup: DeliveryStop;
  dropoff: DeliveryStop;
  package: { category: string; label: string; description: string; weightKg: number | null };
  scheduledFor: string | null;
  price: DeliveryPrice;
  payment: { method: string; status: "unpaid" | "collected" | "refunded" };
  code: string | null;
  canCancel: boolean;
  courierLocation: { lat: number; lon: number; at: string } | null;
  proof: { at: string | null; codeVerified: boolean; signatureName: string; photo: boolean } | null;
  failureReason: string;
  cancelReason: string;
  createdAt: string;
  history: { status: string; label: string; at: string; note: string }[];
  etaMin?: number | null;
}
export interface DeliveryTracking {
  reference: string;
  status: string;
  statusLabel: string;
  serviceLabel: string;
  dropoff: { lat: number; lon: number; address: string; landmark: string };
  pickupArea: string;
  courier: { firstName: string; vehicle: string } | null;
  courierLocation: { lat: number; lon: number; at: string } | null;
  etaMin: number | null;
  history: { label: string; at: string }[];
  expiresAt: string;
}
export interface CourierProfile {
  id: string;
  status: "draft" | "submitted" | "under_review" | "needs_info" | "approved" | "rejected" | "suspended" | "deactivated";
  statusLabel: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  countryCode: string;
  department: string;
  commune: string;
  vehicle: { type?: string; make?: string; model?: string; color?: string; plate?: string };
  documents: { kind: string; label: string; name: string; at: string }[];
  emergencyContact: { name: string; phone: string };
  availability: string;
  payoutMethod: string;
  zones: { id: string; name: string }[];
  online: boolean;
  reviewNote: string;
  submittedAt: string | null;
  editable: boolean;
}
export interface CourierJob {
  id: string;
  reference: string;
  status: string;
  statusLabel: string;
  next: string[];
  pickup: DeliveryStop;
  dropoff: DeliveryStop;
  package: { label: string; weightKg: number | null; description?: string };
  earnings: number;
  cashToCollect: number;
  currency: string;
  scheduledFor: string | null;
}
export interface OpenJob {
  id: string;
  reference: string;
  serviceLabel: string;
  pickup: DeliveryStop;
  dropoff: DeliveryStop;
  package: { label: string; weightKg: number | null };
  distanceKm: number;
  earnings: number;
  cashToCollect: number;
  currency: string;
  scheduledFor: string | null;
}

/* ---------------------------------------------------------------- calls */

const enc = encodeURIComponent;

export type FaceStep = "order" | "accept" | "pickup" | "deliver";
export interface FaceStatus {
  enabled: boolean;
  required: Record<FaceStep, boolean>;
  retentionDays: number;
  consented: boolean;
  consentVersion: string;
  consentText: string;
}

export const deliveryApi = {
  face: () => api<FaceStatus>("/delivery/face"),
  faceConsent: (version: string) => api<FaceStatus>("/delivery/face/consent", { method: "POST", json: { version } }),
  faceStart: (step: FaceStep) => api<{ challengeId: string; expiresAt: string }>(`/delivery/face/start?step=${enc(step)}`, { method: "POST" }),
  faceCapture: (step: FaceStep, challengeId: string, photo: Blob) => {
    const fd = new FormData();
    fd.append("challengeId", challengeId);
    fd.append("photo", photo, "face.jpg");
    return api<{ photoId: string; step: FaceStep; expiresAt: string }>(`/delivery/face?step=${enc(step)}`, { method: "POST", body: fd });
  },
  options: () => api<DeliveryOptions>("/delivery/options"),
  quote: (body: unknown) => api<DeliveryQuote>("/delivery/quote", { method: "POST", json: body }),
  create: (body: unknown) => api<{ duplicate: boolean; order: DeliveryOrder; trackToken: string | null }>("/delivery/orders", { method: "POST", json: body }),
  mine: () => api<{ items: DeliveryOrder[] }>("/delivery/orders"),
  get: (id: string) => api<DeliveryOrder>(`/delivery/orders/${enc(id)}`),
  cancel: (id: string, reason: string) => api<DeliveryOrder>(`/delivery/orders/${enc(id)}/cancel`, { method: "POST", json: { reason } }),
  trackingLink: (id: string) => api<{ token: string; expiresAt: string }>(`/delivery/orders/${enc(id)}/tracking-link`, { method: "POST" }),
  track: (token: string) => api<DeliveryTracking>(`/delivery/track/${enc(token)}`),
  courier: () => api<{ courier: CourierProfile | null }>("/delivery/courier"),
  saveCourier: (body: unknown) => api<{ courier: CourierProfile | null }>("/delivery/courier", { method: "PUT", json: body }),
  uploadDocument: (kind: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return api<{ courier: CourierProfile | null }>(`/delivery/courier/documents/${enc(kind)}`, { method: "POST", body: fd });
  },
  submitCourier: () => api<{ courier: CourierProfile | null }>("/delivery/courier/submit", { method: "POST" }),
  setOnline: (online: boolean) => api<{ online: boolean }>("/delivery/courier/online", { method: "POST", json: { online } }),
  jobs: () => api<{ online: boolean; items: OpenJob[] }>("/delivery/courier/jobs"),
  active: () => api<{ online: boolean; items: CourierJob[] }>("/delivery/courier/active"),
  earnings: () =>
    api<{ totals: Record<string, { earnings: number; cashCollected: number; deliveries: number }>; history: { id: string; reference: string; statusLabel: string; earnings: number; currency: string; at: string }[]; payouts: string }>(
      "/delivery/courier/earnings",
    ),
  accept: (id: string, facePhotoId?: string) => api<CourierJob>(`/delivery/courier/jobs/${enc(id)}/accept`, { method: "POST", json: { facePhotoId } }),
  decline: (id: string) => api<{ declined: boolean }>(`/delivery/courier/jobs/${enc(id)}/decline`, { method: "POST" }),
  advance: (id: string, body: unknown) => api<CourierJob>(`/delivery/courier/jobs/${enc(id)}/status`, { method: "POST", json: body }),
  proof: (id: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return api<{ saved: boolean }>(`/delivery/courier/jobs/${enc(id)}/proof`, { method: "POST", body: fd });
  },
  location: (lat: number, lon: number, accuracyM?: number) => api<{ updated: number }>("/delivery/courier/location", { method: "POST", json: { lat, lon, accuracyM } }),
};

export const mapsApi = {
  config: () => api<MapsConfig>("/map/config"),
  availability: (cc: string, area: { department?: string; commune?: string } = {}) =>
    api<{ countryCode: string; features: Record<string, FeatureState> }>(
      `/map/availability?cc=${enc(cc)}${area.department ? `&department=${enc(area.department)}` : ""}${area.commune ? `&commune=${enc(area.commune)}` : ""}`,
    ),
  roadReports: (b: { south: number; west: number; north: number; east: number }) =>
    api<{ items: RoadReport[] }>(`/map/road-reports?south=${b.south}&west=${b.west}&north=${b.north}&east=${b.east}`),
  myRoadReports: () => api<{ items: RoadReport[] }>("/map/road-reports/mine"),
  addRoadReport: (input: { category: ReportCategory; lat: number; lon: number; accuracyM?: number; description?: string; roadName?: string; expectedHours?: number | null; occurredAt?: string; countryCode?: string }) =>
    api<{ merged: boolean; report: RoadReport }>("/map/road-reports", { method: "POST", json: input }),
  voteRoadReport: (id: string, vote: "confirm" | "gone") => api<RoadReport>(`/map/road-reports/${enc(id)}/${vote}`, { method: "POST" }),
  search: (q: string, near?: { lat: number; lon: number }, cc = "ht") =>
    api<PlaceResult[]>(`/map/search?q=${enc(q)}&cc=${enc(cc)}${near ? `&lat=${near.lat}&lon=${near.lon}` : ""}`),
  reverse: (lat: number, lon: number) => api<ReverseResult>(`/map/reverse?lat=${lat}&lon=${lon}`),
  flight: (body: { origin: { lat: number; lon: number }; destination: { lat: number; lon: number }; departure?: string; arrival?: string; language?: string }) =>
    api<FlightPlan>("/map/flight", { method: "POST", json: body }),
  route: (body: { origin: { lat: number; lon: number }; destination: { lat: number; lon: number }; mode: TravelMode; alternatives?: boolean; avoidHighways?: boolean; language?: string }) =>
    api<RoutePlan>("/map/route", { method: "POST", json: body }),
  businesses: (b: { south: number; west: number; north: number; east: number }, category?: string) =>
    api<PlaceResult[]>(`/map/businesses?south=${b.south}&west=${b.west}&north=${b.north}&east=${b.east}${category ? `&category=${enc(category)}` : ""}`),
  streetView: (lat: number, lon: number) =>
    api<{ id?: string; imageUrl?: string; capturedAt?: string | null; viewerUrl?: string; available?: false }>(`/map/street-view?lat=${lat}&lon=${lon}`),

  places: (kind?: LocationKind) => api<SavedLocation[]>(`/map/places${kind ? `?kind=${kind}` : ""}`),
  createPlace: (input: SaveLocationInput) => api<SavedLocation>("/map/places", { method: "POST", json: input }),
  updatePlace: (id: string, input: Partial<SaveLocationInput>) => api<SavedLocation>(`/map/places/${enc(id)}`, { method: "PATCH", json: input }),
  deletePlace: (id: string) => api<{ removed: boolean }>(`/map/places/${enc(id)}`, { method: "DELETE" }),
  sharePlace: (id: string, days = 30) => api<{ token: string; expiresAt: string; path: string }>(`/map/places/${enc(id)}/share`, { method: "POST", json: { days } }),
  unsharePlace: (id: string) => api<{ shared: false }>(`/map/places/${enc(id)}/share`, { method: "DELETE" }),
  shared: (token: string) => api<SharedPlace>(`/map/shared/${enc(token)}`),
  requestVerification: (id: string, message?: string) =>
    api<SavedLocation>(`/map/places/${enc(id)}/verification`, { method: "POST", json: message ? { message } : {} }),

  publicPlaces: (b: { south: number; west: number; north: number; east: number }) =>
    api<PublicPlace[]>(`/map/public-places?south=${b.south}&west=${b.west}&north=${b.north}&east=${b.east}`),
  publicPlace: (id: string) => api<PublicPlace>(`/map/public-places/${enc(id)}`),
  myPublicPlaces: () => api<PublicPlace[]>("/map/public-places/mine"),
  addPublicPlace: (input: SavePublicPlaceInput) => api<PublicPlace>("/map/public-places", { method: "POST", json: input }),
  updatePublicPlace: (id: string, input: Partial<SavePublicPlaceInput>) => api<PublicPlace>(`/map/public-places/${enc(id)}`, { method: "PATCH", json: input }),
  requestPlaceChange: (id: string, body: { kind: "change" | "remove"; changes?: Partial<SavePublicPlaceInput>; message: string }) =>
    api<PlaceChangeRequest>(`/map/public-places/${enc(id)}/change-requests`, { method: "POST", json: body }),
  myPlaceChanges: () => api<{ items: PlaceChangeRequest[] }>("/map/public-places/change-requests/mine"),
  cancelPlaceChange: (id: string) => api<PlaceChangeRequest>(`/map/public-places/change-requests/${enc(id)}/cancel`, { method: "POST" }),
  removePublicPlace: (id: string) => api<{ removed: boolean }>(`/map/public-places/${enc(id)}`, { method: "DELETE" }),

  savedRoutes: () => api<SavedRoute[]>("/map/saved-routes"),
  saveRoute: (body: Omit<SavedRoute, "id" | "createdAt">) => api<SavedRoute>("/map/saved-routes", { method: "POST", json: body }),
  deleteRoute: (id: string) => api<{ removed: boolean }>(`/map/saved-routes/${enc(id)}`, { method: "DELETE" }),
};
