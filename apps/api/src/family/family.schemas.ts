import { Schema } from "mongoose";

import { LINK_STATUSES, RELATIONSHIPS, REQUEST_TYPES } from "./family.rules";

/**
 * Family records. New collections only: nothing existing is changed.
 *  - fockis_family_guardians: an adult who turned on Family Management.
 *  - fockis_family_links: one guardian ↔ one teen (invitation, then supervision).
 *  - fockis_family_requests: teen requests (more access, a review, safety help).
 * Invitation tokens are stored as SHA-256 hashes only.
 */
export const FAMILY_MODELS = {
  guardian: "FockisFamilyGuardian",
  link: "FockisFamilyLink",
  request: "FockisFamilyRequest",
} as const;

const History = new Schema(
  { at: { type: Date, default: () => new Date() }, action: String, by: String, note: { type: String, default: "" } },
  { _id: false },
);

export const FamilyGuardianSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true, unique: true, index: true },
    status: { type: String, enum: ["active", "suspended"], default: "active" },
    attestedAt: { type: Date, required: true },
    // How the adult confirmed it was them: password (+ two-factor when on).
    confirmedWith: { type: String, default: "password_reauth" },
    alerts: {
      requests: { type: Boolean, default: true },
      relationshipChanges: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
    },
    history: { type: [History], default: [] },
  },
  { timestamps: true, collection: "fockis_family_guardians" },
);

export const FamilyLinkSchema = new Schema(
  {
    guardianId: { type: Schema.Types.ObjectId, required: true, index: true },
    // Empty until a matching teen account accepts (so nothing reveals whether an account exists).
    teenId: { type: Schema.Types.ObjectId, default: null, index: true },
    status: { type: String, enum: LINK_STATUSES, default: "pending", index: true },
    initiatedBy: { type: String, enum: ["guardian", "teen"], required: true },
    relationship: { type: String, enum: RELATIONSHIPS, default: "parent" },
    invite: {
      kind: { type: String, enum: ["existing", "new", "teen_request"], default: "existing" },
      identifier: { type: String, default: "" }, // email or username as typed (lower-case)
      displayName: { type: String, default: "" }, // first name typed by the guardian for a new teen
      tokenHash: { type: String, default: null, index: true },
      expiresAt: { type: Date, default: null },
    },
    // Matched account when the invite was sent (never shown to the inviter).
    matchedUserId: { type: Schema.Types.ObjectId, default: null, index: true },
    restrictions: { type: Schema.Types.Mixed, default: {} },
    grants: { type: [{ feature: String, until: Date, _id: false }], default: [] },
    confirmedByTeenAt: { type: Date, default: null },
    confirmedByGuardianAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    reportedAt: { type: Date, default: null },
    history: { type: [History], default: [] },
  },
  { timestamps: true, collection: "fockis_family_links" },
);
FamilyLinkSchema.index({ teenId: 1, status: 1 });
FamilyLinkSchema.index({ guardianId: 1, status: 1 });

export const FamilyRequestSchema = new Schema(
  {
    linkId: { type: Schema.Types.ObjectId, default: null, index: true },
    teenId: { type: Schema.Types.ObjectId, required: true, index: true },
    guardianId: { type: Schema.Types.ObjectId, default: null, index: true },
    type: { type: String, enum: REQUEST_TYPES, required: true },
    feature: { type: String, default: "" },
    message: { type: String, default: "", maxlength: 500 },
    status: { type: String, enum: ["pending", "approved", "declined", "expired", "cancelled", "sent_to_safety"], default: "pending", index: true },
    duration: { type: String, default: "" },
    expiresAt: { type: Date, default: null },
    decidedAt: { type: Date, default: null },
    decidedBy: { type: Schema.Types.ObjectId, default: null },
  },
  { timestamps: true, collection: "fockis_family_requests" },
);

export const FAMILY_SCHEMAS = [
  { name: FAMILY_MODELS.guardian, schema: FamilyGuardianSchema },
  { name: FAMILY_MODELS.link, schema: FamilyLinkSchema },
  { name: FAMILY_MODELS.request, schema: FamilyRequestSchema },
];
