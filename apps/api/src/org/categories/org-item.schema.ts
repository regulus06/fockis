/**
 * org-item.schema.ts — category records of an organization: services,
 * products, campaigns, projects, teams, players, matches, standings,
 * initiatives, documents, membership levels, artists, exhibitions,
 * specialists, programs, resources, solutions, pages…
 *
 * One collection for every category; `kind` and `fields` are validated
 * against the category configuration (category-config.data.ts).
 */

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

@Schema({ timestamps: true, collection: 'church_org_items', minimize: false })
export class OrgItem {
  @Prop({ type: Types.ObjectId, required: true, index: true }) organizationId!: Types.ObjectId;
  /** Category of the organization when the record was made. */
  @Prop({ type: String, required: true }) category!: string;
  @Prop({ type: String, required: true }) kind!: string;
  @Prop({ type: String, required: true, maxlength: 160 }) title!: string;
  @Prop({ type: Object, default: () => ({}) }) fields!: Record<string, unknown>;
  /** published = visible according to `visibility`; draft = administrators only. */
  @Prop({ type: String, enum: ['published', 'draft'], default: 'published' }) status!: 'published' | 'draft';
  @Prop({ type: String, enum: ['public', 'members'], default: 'public' }) visibility!: 'public' | 'members';
  @Prop({ type: Number, default: 0 }) order!: number;
  @Prop({ type: Types.ObjectId, default: null }) createdBy?: Types.ObjectId | null;
  @Prop({ type: Types.ObjectId, default: null }) updatedBy?: Types.ObjectId | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export type OrgItemDocument = HydratedDocument<OrgItem>;
export const OrgItemSchema = SchemaFactory.createForClass(OrgItem);
OrgItemSchema.index({ organizationId: 1, kind: 1, status: 1, order: 1 });
