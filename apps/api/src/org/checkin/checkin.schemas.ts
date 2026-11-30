/**
 * Smart Check-in collections (all new). Attendance itself stays in the
 * existing records: members → church_attendance (one record per member per
 * session, unique index), visitors → Connect visits, sessions → Services &
 * Schedules occurrences.
 */

import { Schema } from 'mongoose';

const OID = Schema.Types.ObjectId;

export const CHECKIN_MODELS = {
  settings: 'CheckinSettings',
  display: 'CheckinDisplay',
  device: 'CheckinTrustedDevice',
  otp: 'CheckinOtp',
  correction: 'AttendanceCorrection',
} as const;

export type Lean = Record<string, any>;

export const CheckinSettingsSchema = new Schema(
  {
    organizationId: { type: OID, required: true, unique: true },
    enabled: { type: Boolean, default: true },
    qrRotationSeconds: { type: Number, default: 60 },
    passMinutes: { type: Number, default: 15 },
    closingSoonMinutes: { type: Number, default: 10 },
    /** standard | trusted_device | approval | location */
    verification: { type: String, default: 'standard' },
    location: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      radiusMeters: { type: Number, default: 300 },
    },
    trustedDeviceDays: { type: Number, default: 180 },
    selfService: { type: Boolean, default: true },
    emailVerification: { type: Boolean, default: true },
    burstLimit: { type: Number, default: 8 },
    notify: {
      memberConfirmation: { type: Boolean, default: true },
      lateToStaff: { type: Boolean, default: false },
      corrections: { type: Boolean, default: true },
      suspicious: { type: Boolean, default: true },
      displayOffline: { type: Boolean, default: true },
      attendanceOpen: { type: Boolean, default: false },
      attendanceClosing: { type: Boolean, default: false },
    },
    defaultDisplay: { type: Object, default: null },
    updatedBy: { type: OID, default: null },
  },
  { timestamps: true, collection: 'organization_checkin_settings' },
);

export const CheckinDisplaySchema = new Schema(
  {
    organizationId: { type: OID, required: true, index: true },
    name: { type: String, required: true, maxlength: 80 },
    location: { type: String, default: '', maxlength: 120 },
    branchId: { type: OID, default: null },
    departmentId: { type: OID, default: null },
    /** A recurring service: the display follows its occurrences automatically. */
    serviceId: { type: OID, default: null },
    /** A pinned occurrence (overrides the service while it is not over). */
    occurrenceId: { type: OID, default: null },
    settings: { type: Object, default: {} },
    /** Only the SHA-256 of the display token is stored. */
    tokenHash: { type: String, required: true, unique: true },
    /** Random value the link token is derived from (useless without the server secret). */
    tokenNonce: { type: String, required: true },
    status: { type: String, enum: ['active', 'disabled', 'revoked'], default: 'active', index: true },
    version: { type: Number, default: 1 },
    lastSeenAt: { type: Date, default: null },
    lastUserAgent: { type: String, default: '' },
    offlineNotifiedAt: { type: Date, default: null },
    createdBy: { type: OID, default: null },
    updatedBy: { type: OID, default: null },
  },
  { timestamps: true, collection: 'organization_checkin_displays' },
);

export const CheckinTrustedDeviceSchema = new Schema(
  {
    organizationId: { type: OID, required: true },
    userId: { type: OID, required: true },
    membershipId: { type: OID, required: true },
    tokenHash: { type: String, required: true, unique: true },
    label: { type: String, default: '', maxlength: 120 },
    lastUsedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'organization_checkin_devices' },
);
CheckinTrustedDeviceSchema.index({ organizationId: 1, membershipId: 1 });

export const CheckinOtpSchema = new Schema(
  {
    organizationId: { type: OID, required: true },
    emailHash: { type: String, required: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    usedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: 'organization_checkin_otps' },
);
CheckinOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
CheckinOtpSchema.index({ organizationId: 1, emailHash: 1, createdAt: -1 });

export const AttendanceCorrectionSchema = new Schema(
  {
    organizationId: { type: OID, required: true },
    occurrenceId: { type: OID, required: true },
    membershipId: { type: OID, required: true },
    userId: { type: OID, required: true },
    /** present | late | excused */
    requested: { type: String, required: true },
    arrivalTime: { type: String, default: '' },
    note: { type: String, default: '', maxlength: 500 },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'cancelled'], default: 'pending', index: true },
    reviewNote: { type: String, default: '', maxlength: 500 },
    reviewedBy: { type: OID, default: null },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'organization_attendance_corrections' },
);
AttendanceCorrectionSchema.index({ organizationId: 1, status: 1, createdAt: -1 });
AttendanceCorrectionSchema.index({ organizationId: 1, membershipId: 1, occurrenceId: 1 });

export const CHECKIN_SCHEMAS = [
  { name: CHECKIN_MODELS.settings, schema: CheckinSettingsSchema },
  { name: CHECKIN_MODELS.display, schema: CheckinDisplaySchema },
  { name: CHECKIN_MODELS.device, schema: CheckinTrustedDeviceSchema },
  { name: CHECKIN_MODELS.otp, schema: CheckinOtpSchema },
  { name: CHECKIN_MODELS.correction, schema: AttendanceCorrectionSchema },
];
