import { Schema, Types } from "mongoose";

import { MAP_FEATURES, REPORT_CATEGORIES, REPORT_STATUSES, STAGES } from "./map-ops.constants";

const OID = Schema.Types.ObjectId;

/* ============================================================================
   map_feature_availability — one row per country (+ optional region) and
   feature. No row = the default (see defaultStage).
   region: "" (whole country), "department:Nord-Est" or "commune:Ouanaminthe".
============================================================================ */

export const FeatureAvailabilitySchema = new Schema(
  {
    countryCode: { type: String, required: true, uppercase: true, minlength: 2, maxlength: 2 },
    region: { type: String, default: "", maxlength: 120 },
    feature: { type: String, enum: MAP_FEATURES, required: true },
    stage: { type: String, enum: STAGES, required: true },
    /** Public notice shown with the feature (maintenance, coming to your area…). */
    message: { type: String, default: "", maxlength: 300 },
    updatedBy: { type: OID, ref: "User", default: null },
    history: {
      type: [new Schema({ stage: String, message: String, by: { type: OID, default: null }, at: { type: Date, default: () => new Date() } }, { _id: false })],
      default: [],
    },
  },
  { collection: "map_feature_availability", timestamps: true },
);
FeatureAvailabilitySchema.index({ countryCode: 1, region: 1, feature: 1 }, { unique: true });

/* ============================================================================
   map_road_reports — blocked roads, floods, wrong street names…
   Reporter identity is never shown publicly.
============================================================================ */

const ReportEvent = new Schema(
  {
    action: { type: String, required: true },
    by: { type: OID, default: null },
    note: { type: String, default: "", maxlength: 500 },
    at: { type: Date, default: () => new Date() },
  },
  { _id: false },
);

export const RoadReportSchema = new Schema(
  {
    category: { type: String, enum: REPORT_CATEGORIES, required: true },
    description: { type: String, default: "", maxlength: 600 },
    /** GeoJSON for a 2dsphere index; lat / lon also kept as numbers for box queries. */
    location: { type: { type: String, enum: ["Point"], default: "Point" }, coordinates: { type: [Number], required: true } },
    lat: { type: Number, required: true },
    lon: { type: Number, required: true },
    accuracyM: { type: Number, default: null },
    countryCode: { type: String, default: "", maxlength: 2 },
    department: { type: String, default: "", maxlength: 80 },
    commune: { type: String, default: "", maxlength: 80 },
    roadName: { type: String, default: "", maxlength: 120 },
    occurredAt: { type: Date, default: () => new Date() },
    expectedHours: { type: Number, default: null },
    /** Null = no automatic expiry (map corrections). */
    expiresAt: { type: Date, default: null },
    status: { type: String, enum: REPORT_STATUSES, default: "reported" },
    reporterId: { type: OID, ref: "User", required: true },
    confirmedBy: { type: [OID], default: [] },
    goneBy: { type: [OID], default: [] },
    reviewNote: { type: String, default: "", maxlength: 500 },
    reviewedBy: { type: OID, default: null },
    reviewedAt: { type: Date, default: null },
    history: { type: [ReportEvent], default: [] },
  },
  { collection: "map_road_reports", timestamps: true },
);
RoadReportSchema.index({ location: "2dsphere" });
RoadReportSchema.index({ status: 1, lat: 1, lon: 1 });
RoadReportSchema.index({ status: 1, expiresAt: 1 });
RoadReportSchema.index({ reporterId: 1, createdAt: -1 });

export const MAP_OPS_MODELS = { availability: "MapFeatureAvailability", report: "MapRoadReport" } as const;
export const MAP_OPS_SCHEMAS = [
  { name: MAP_OPS_MODELS.availability, schema: FeatureAvailabilitySchema },
  { name: MAP_OPS_MODELS.report, schema: RoadReportSchema },
];

export type Lean = Record<string, any>;
export const oid = (v: unknown): Types.ObjectId | null => (Types.ObjectId.isValid(String(v ?? "")) && String(v).length === 24 ? new Types.ObjectId(String(v)) : null);
