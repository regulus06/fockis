/**
 * Fockis Connect — visitor registration records.
 *
 *   organization_connect_settings  one per organization (form on/off, button, field modes, version)
 *   organization_visitors          a visitor profile (one person, one organization)
 *   organization_visitor_visits    one record per visit (never merged, never reset)
 *
 * Profiles are matched only on an exact email or phone number (never on a
 * name). Answers are stored as label/value snapshots with the form version,
 * so later form changes never change past records. Sensitive answers (e.g.
 * prayer requests) are stored apart and are not selected by default.
 */

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export const CONNECT_SOURCES = ['page', 'link', 'qr', 'kiosk', 'admin'] as const;
export type ConnectSource = (typeof CONNECT_SOURCES)[number];

/* -------------------------------------------------------------- settings */

@Schema({ timestamps: true, collection: 'organization_connect_settings' })
export class ConnectSettings {
  @Prop({ type: Types.ObjectId, required: true, unique: true })
  organizationId!: Types.ObjectId;

  /** Accept registrations at all. */
  @Prop({ type: Boolean, default: true })
  enabled!: boolean;

  /** Show the button on the public organization page. */
  @Prop({ type: Boolean, default: true })
  showButton!: boolean;

  /** Empty = the category's default label. */
  @Prop({ type: String, default: '', maxlength: 40 })
  buttonLabel!: string;

  /** Empty = Fockis blue. #RRGGBB only. */
  @Prop({ type: String, default: '', maxlength: 7 })
  buttonColor!: string;

  @Prop({ type: String, enum: ['hero', 'floating'], default: 'hero' })
  buttonPosition!: 'hero' | 'floating';

  @Prop({ type: String, default: '', maxlength: 80 })
  title!: string;

  @Prop({ type: String, default: '', maxlength: 400 })
  welcomeMessage!: string;

  @Prop({ type: String, default: '', maxlength: 400 })
  confirmationMessage!: string;

  /** Offer "Become a member" after registering (when the organization accepts requests). */
  @Prop({ type: Boolean, default: true })
  membershipEnabled!: boolean;

  /** fieldId → required | optional | hidden */
  @Prop({ type: Object, default: {} })
  fieldModes!: Record<string, string>;

  /** Bumped when the form's questions change (answers keep their version). */
  @Prop({ type: Number, default: 1 })
  formVersion!: number;

  @Prop({ type: Types.ObjectId, default: null })
  updatedBy!: Types.ObjectId | null;
}
export type ConnectSettingsDocument = HydratedDocument<ConnectSettings>;
export const ConnectSettingsSchema = SchemaFactory.createForClass(ConnectSettings);

/* --------------------------------------------------------------- answers */

@Schema({ _id: false })
export class ConnectAnswer {
  @Prop({ type: String, required: true }) id!: string;
  @Prop({ type: String, required: true }) label!: string;
  /** Display value ("Yes", "Learn more about the church, Join a ministry"). */
  @Prop({ type: String, default: '' }) value!: string;
}
export const ConnectAnswerSchema = SchemaFactory.createForClass(ConnectAnswer);

/* --------------------------------------------------------------- visitor */

@Schema({ timestamps: true, collection: 'organization_visitors' })
export class Visitor {
  @Prop({ type: Types.ObjectId, required: true, index: true })
  organizationId!: Types.ObjectId;

  /** Signed-in Fockis account, when the visitor was signed in. */
  @Prop({ type: Types.ObjectId, default: null })
  userId!: Types.ObjectId | null;

  @Prop({ type: String, required: true, trim: true, maxlength: 80 }) firstName!: string;
  @Prop({ type: String, default: '', trim: true, maxlength: 80 }) lastName!: string;
  @Prop({ type: String, default: '', trim: true, lowercase: true, maxlength: 160 }) email!: string;
  @Prop({ type: String, default: '', trim: true, maxlength: 40 }) phone!: string;
  /** Digits only, for matching. */
  @Prop({ type: String, default: '' }) phoneKey!: string;
  @Prop({ type: String, default: '', maxlength: 2 }) country!: string;
  @Prop({ type: String, default: '', maxlength: 80 }) city!: string;

  @Prop({ type: Number, default: 0 }) visitCount!: number;
  @Prop({ type: Date, default: null }) firstVisitAt!: Date | null;
  @Prop({ type: Date, default: null }) lastVisitAt!: Date | null;

  /** Contact consent: unchecked by default; latest answer and when. */
  @Prop({ type: Boolean, default: false }) contactConsent!: boolean;
  @Prop({ type: Date, default: null }) contactConsentAt!: Date | null;

  createdAt?: Date;
  updatedAt?: Date;
}
export type VisitorDocument = HydratedDocument<Visitor>;
export const VisitorSchema = SchemaFactory.createForClass(Visitor);
VisitorSchema.index({ organizationId: 1, email: 1 }, { partialFilterExpression: { email: { $gt: '' } } });
VisitorSchema.index({ organizationId: 1, phoneKey: 1 }, { partialFilterExpression: { phoneKey: { $gt: '' } } });
VisitorSchema.index({ organizationId: 1, userId: 1 }, { partialFilterExpression: { userId: { $type: 'objectId' } } });
VisitorSchema.index({ organizationId: 1, lastVisitAt: -1 });

/* ----------------------------------------------------------------- visit */

@Schema({ timestamps: true, collection: 'organization_visitor_visits' })
export class VisitorVisit {
  @Prop({ type: Types.ObjectId, required: true })
  organizationId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, index: true })
  visitorId!: Types.ObjectId;

  /** Short public reference shown on the confirmation (not the database ID). */
  @Prop({ type: String, required: true })
  reference!: string;

  @Prop({ type: Types.ObjectId, default: null }) branchId!: Types.ObjectId | null;
  @Prop({ type: String, default: '' }) branchName!: string;
  @Prop({ type: String, default: '', maxlength: 120 }) service!: string;
  /** Services & Schedules occurrence the visitor attended (when they chose one). */
  @Prop({ type: Types.ObjectId, default: null, index: true }) serviceOccurrenceId!: Types.ObjectId | null;

  /** Visit day in the organization's time zone (YYYY-MM-DD). */
  @Prop({ type: String, required: true }) visitDate!: string;
  @Prop({ type: Date, required: true }) submittedAt!: Date;
  @Prop({ type: String, default: 'UTC' }) timeZone!: string;

  @Prop({ type: String, default: '', maxlength: 120 }) purpose!: string;
  /** true = first visit, false = returning, null = not answered. */
  @Prop({ type: Boolean, default: null }) firstTime!: boolean | null;
  @Prop({ type: String, enum: CONNECT_SOURCES, default: 'link' }) source!: ConnectSource;
  @Prop({ type: Number, default: 1 }) formVersion!: number;
  @Prop({ type: String, default: 'other' }) category!: string;

  @Prop({ type: [ConnectAnswerSchema], default: [] }) responses!: ConnectAnswer[];
  /** Sensitive answers (prayer requests…): only for staff who may see private information. */
  @Prop({ type: [ConnectAnswerSchema], default: [], select: false }) privateResponses!: ConnectAnswer[];

  @Prop({ type: Boolean, default: false }) contactConsent!: boolean;
  @Prop({ type: [String], default: [] }) interests!: string[];
  @Prop({ type: Number, default: 0 }) guests!: number;

  /** Same person + same day + same 10 minutes → one record (double taps, retries). */
  @Prop({ type: String, required: true, select: false }) dedupeKey!: string;

  createdAt?: Date;
  updatedAt?: Date;
}
export type VisitorVisitDocument = HydratedDocument<VisitorVisit>;
export const VisitorVisitSchema = SchemaFactory.createForClass(VisitorVisit);
VisitorVisitSchema.index({ organizationId: 1, visitDate: -1 });
VisitorVisitSchema.index({ organizationId: 1, submittedAt: -1 });
VisitorVisitSchema.index({ organizationId: 1, dedupeKey: 1 }, { unique: true });
VisitorVisitSchema.index({ organizationId: 1, reference: 1 }, { unique: true });
