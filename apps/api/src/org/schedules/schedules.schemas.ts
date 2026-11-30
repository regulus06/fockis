/**
 * Services & Schedules collections. All new collections; nothing existing is
 * changed. Occurrences link to the existing systems instead of copying them:
 * attendance → church_events + church_attendance (existing), visitors →
 * Connect visits, planned visits → organization_visits, live → church_live_events.
 */

import { Schema, Types } from 'mongoose';

const OID = Schema.Types.ObjectId;

export const SCHEDULE_MODELS = {
  settings: 'ScheduleSettings',
  service: 'OrgService',
  occurrence: 'ServiceOccurrence',
  hours: 'OpeningHours',
  exception: 'HoursException',
} as const;

export type Lean = Record<string, any>;

/* -------------------------------------------------------------- settings */

export const ScheduleSettingsSchema = new Schema(
  {
    organizationId: { type: OID, required: true },
    /** null = the organization; a branch can have its own thresholds / time zone. */
    branchId: { type: OID, default: null },
    enabled: { type: Boolean, default: true },
    timeZone: { type: String, default: '' },
    timeFormat: { type: String, enum: ['12', '24'], default: '12' },
    weekStart: { type: Number, default: 0 },
    defaultDuration: { type: Number, default: 90 },
    defaultRecurrence: { type: String, default: 'weekly' },
    defaultVisibility: { type: String, default: 'public' },
    openingSoonMinutes: { type: Number, default: 30 },
    closingSoonMinutes: { type: Number, default: 30 },
    startingSoonMinutes: { type: Number, default: 30 },
    endingSoonMinutes: { type: Number, default: 15 },
    publicStatus: { type: Boolean, default: true },
    publicSchedule: { type: Boolean, default: true },
    publicCalendar: { type: Boolean, default: true },
    countdowns: { type: Boolean, default: true },
    guestRegistration: { type: Boolean, default: true },
    memberInvitations: { type: Boolean, default: true },
    checkInOpensMinutes: { type: Number, default: 30 },
    checkInClosesMinutes: { type: Number, default: 60 },
    lateAfterMinutes: { type: Number, default: 0 },
    notifyOnPublish: { type: Boolean, default: false },
    notifyOnChange: { type: Boolean, default: true },
    reminders: { type: Boolean, default: true },
    reminderMinutes: { type: Number, default: 60 },
    retentionYears: { type: Number, default: 0 },
    primaryHoursKind: { type: String, default: 'visiting' },
    /** Public page section (Customize Page). */
    section: {
      show: { type: Boolean, default: true },
      title: { type: String, default: '' },
      layout: { type: String, default: 'expanded' },
      showHours: { type: Boolean, default: true },
      showStatus: { type: Boolean, default: true },
      showToday: { type: Boolean, default: true },
      featuredServiceIds: { type: [OID], default: [] },
      upcomingCount: { type: Number, default: 4 },
      accent: { type: String, default: '' },
      backgroundUrl: { type: String, default: '' },
      order: { type: Number, default: 0 },
    },
    updatedBy: { type: OID, default: null },
  },
  { timestamps: true, collection: 'organization_schedule_settings' },
);
ScheduleSettingsSchema.index({ organizationId: 1, branchId: 1 }, { unique: true });

/* --------------------------------------------------------------- service */

export const OrgServiceSchema = new Schema(
  {
    organizationId: { type: OID, required: true, index: true },
    /** Splitting a series ("this and future") keeps the same seriesId. */
    seriesId: { type: OID, default: null, index: true },
    name: { type: String, required: true, maxlength: 120 },
    type: { type: String, default: 'other', maxlength: 60 },
    typeLabel: { type: String, default: '', maxlength: 60 },
    shortDescription: { type: String, default: '', maxlength: 200 },
    description: { type: String, default: '', maxlength: 4000 },
    coverUrl: { type: String, default: '' },
    icon: { type: String, default: 'calendar' },
    branchId: { type: OID, default: null, index: true },
    departmentId: { type: OID, default: null },
    responsibleMembershipId: { type: OID, default: null },
    contactEmail: { type: String, default: '' },
    contactPhone: { type: String, default: '' },
    /** Internal note, never public. */
    adminNote: { type: String, default: '', maxlength: 1000 },
    schedule: {
      startDate: { type: String, required: true },
      startTime: { type: String, required: true },
      endTime: { type: String, required: true },
      timeZone: { type: String, required: true },
      recurrence: {
        type: { type: String, default: 'weekly' },
        interval: { type: Number, default: 1 },
        unit: { type: String, default: 'week' },
        weekdays: { type: [Number], default: [] },
        monthlyMode: { type: String, default: 'day' },
        endDate: { type: String, default: null },
      },
    },
    participation: { type: String, enum: ['in_person', 'online', 'hybrid'], default: 'in_person' },
    location: {
      name: { type: String, default: '' },
      address: { type: String, default: '' },
    },
    online: {
      source: { type: String, enum: ['none', 'fockis_live', 'meeting', 'external'], default: 'none' },
      liveEventId: { type: OID, default: null },
      /** Approved external link (https). Shown only around the service time. */
      url: { type: String, default: '' },
      label: { type: String, default: '' },
    },
    registration: {
      mode: { type: String, enum: ['none', 'optional', 'required'], default: 'none' },
      guests: { type: Boolean, default: true },
      members: { type: Boolean, default: true },
      capacity: { type: Number, default: null },
      opensHoursBefore: { type: Number, default: null },
      closesMinutesBefore: { type: Number, default: 0 },
      waitlist: { type: Boolean, default: false },
    },
    attendance: {
      enabled: { type: Boolean, default: true },
      members: { type: Boolean, default: true },
      visitors: { type: Boolean, default: true },
      qr: { type: Boolean, default: true },
      manual: { type: Boolean, default: true },
      online: { type: Boolean, default: false },
      opensMinutesBefore: { type: Number, default: 30 },
      closesMinutesAfter: { type: Number, default: 60 },
      lateTracking: { type: Boolean, default: false },
      /** Smart Check-in: minutes after the start before an arrival counts as late. */
      graceMinutes: { type: Number, default: 0 },
      /** Who is expected: all | branch | department | group. */
      eligible: { type: String, default: 'all' },
      groupId: { type: OID, default: null },
    },
    publication: {
      status: { type: String, enum: ['draft', 'scheduled', 'published', 'paused', 'archived'], default: 'draft', index: true },
      publishAt: { type: Date, default: null },
      visibility: { type: String, enum: ['public', 'members', 'private'], default: 'public' },
      showOnSchedule: { type: Boolean, default: true },
      showOnCalendar: { type: Boolean, default: true },
      allowVisitorRegistration: { type: Boolean, default: true },
      allowInvites: { type: Boolean, default: true },
      featured: { type: Boolean, default: false },
      publishedAt: { type: Date, default: null },
      pausedAt: { type: Date, default: null },
    },
    /** Occurrences exist up to this local date (idempotent generation). */
    generatedThrough: { type: String, default: '' },
    archivedAt: { type: Date, default: null },
    createdBy: { type: OID, default: null },
    updatedBy: { type: OID, default: null },
  },
  { timestamps: true, collection: 'organization_services' },
);
OrgServiceSchema.index({ organizationId: 1, 'publication.status': 1 });

/* ------------------------------------------------------------ occurrence */

export const ServiceOccurrenceSchema = new Schema(
  {
    organizationId: { type: OID, required: true },
    serviceId: { type: OID, required: true },
    /** The series date this occurrence belongs to (local, YYYY-MM-DD). Never changes. */
    date: { type: String, required: true },
    branchId: { type: OID, default: null },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    timeZone: { type: String, required: true },
    status: { type: String, enum: ['scheduled', 'cancelled', 'rescheduled', 'postponed'], default: 'scheduled' },
    /** Edited on its own ("this occurrence only"): series edits leave it alone. */
    overridden: { type: Boolean, default: false },
    originalStartsAt: { type: Date, default: null },
    publicNote: { type: String, default: '', maxlength: 300 },
    cancelReason: { type: String, default: '', maxlength: 300 },
    /** Snapshot kept for history (editing the service never rewrites past occurrences). */
    name: { type: String, default: '' },
    participation: { type: String, default: 'in_person' },
    locationName: { type: String, default: '' },
    /** Existing church event used by the existing attendance records (created when needed). */
    churchEventId: { type: OID, default: null },
    liveEventId: { type: OID, default: null },
    recordingUrl: { type: String, default: '' },
    reminderSentAt: { type: Date, default: null },
    /** Smart Check-in: opened / closed by an administrator. */
    checkinOverride: { type: String, default: null },
    checkinOverrideAt: { type: Date, default: null },
    checkinOpenNotifiedAt: { type: Date, default: null },
    checkinClosingNotifiedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'organization_service_occurrences' },
);
ServiceOccurrenceSchema.index({ serviceId: 1, date: 1 }, { unique: true });
ServiceOccurrenceSchema.index({ organizationId: 1, startsAt: 1 });
ServiceOccurrenceSchema.index({ churchEventId: 1 }, { sparse: true });

/* --------------------------------------------------------- opening hours */

const PeriodSchema = new Schema({ open: String, close: String }, { _id: false });
const DaySchema = new Schema({ day: Number, mode: { type: String, default: 'closed' }, periods: { type: [PeriodSchema], default: [] } }, { _id: false });

export const OpeningHoursSchema = new Schema(
  {
    organizationId: { type: OID, required: true },
    branchId: { type: OID, default: null },
    /** office | visiting | reception | department | appointment | custom */
    kind: { type: String, default: 'visiting' },
    label: { type: String, default: '', maxlength: 60 },
    /** Seasonal: "MM-DD" to "MM-DD" (inclusive). Empty = all year. */
    seasonFrom: { type: String, default: '' },
    seasonTo: { type: String, default: '' },
    published: { type: Boolean, default: true },
    days: { type: [DaySchema], default: [] },
    updatedBy: { type: OID, default: null },
  },
  { timestamps: true, collection: 'organization_opening_hours' },
);
OpeningHoursSchema.index({ organizationId: 1, branchId: 1, kind: 1, seasonFrom: 1 }, { unique: true });

/* ------------------------------------------------ closures / special hours */

export const HoursExceptionSchema = new Schema(
  {
    organizationId: { type: OID, required: true },
    /** null = every location. */
    branchId: { type: OID, default: null },
    type: { type: String, default: 'holiday' },
    closed: { type: Boolean, default: true },
    periods: { type: [PeriodSchema], default: [] },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    title: { type: String, default: '', maxlength: 120 },
    publicNote: { type: String, default: '', maxlength: 500 },
    announce: { type: Boolean, default: false },
    cancelledAt: { type: Date, default: null },
    createdBy: { type: OID, default: null },
  },
  { timestamps: true, collection: 'organization_hours_exceptions' },
);
HoursExceptionSchema.index({ organizationId: 1, endsAt: 1 });

export const SCHEDULE_SCHEMAS = [
  { name: SCHEDULE_MODELS.settings, schema: ScheduleSettingsSchema },
  { name: SCHEDULE_MODELS.service, schema: OrgServiceSchema },
  { name: SCHEDULE_MODELS.occurrence, schema: ServiceOccurrenceSchema },
  { name: SCHEDULE_MODELS.hours, schema: OpeningHoursSchema },
  { name: SCHEDULE_MODELS.exception, schema: HoursExceptionSchema },
];

export type ObjectIdLike = Types.ObjectId | string;
