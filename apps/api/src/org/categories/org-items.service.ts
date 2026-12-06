/**
 * org-items.service.ts — create, list, update and delete an organization's
 * category records (see org-item.schema.ts).
 *
 * Access:
 *   - administrators (owner / admin, or the update_organization permission)
 *     manage records and see drafts;
 *   - active members also see published "members" records;
 *   - everyone else sees published "public" records of active organizations.
 * A record kind is allowed only when it belongs to the organization's
 * category and its tool is turned on.
 */

import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import { Organization } from '../organizations/schemas/organization.schema';
import { MembersService } from '../members/services/members.service';
import { ChurchPermission } from '../enums/permission.enum';
import { MembershipStatus } from '../enums/membership-status.enum';
import { OrgItem, OrgItemDocument } from './org-item.schema';
import { categoryDef, categoryOfOrganization, cleanItemFields, featuresOf, kindDef } from './category-config';

type Lean = Record<string, any>;
const MAX_PER_KIND = 500;

export interface OrgItemInput {
  kind?: string;
  title?: string;
  fields?: Record<string, unknown>;
  status?: string;
  visibility?: string;
  order?: number;
}

@Injectable()
export class OrgItemsService {
  constructor(
    @InjectModel(OrgItem.name) private readonly items: Model<OrgItemDocument>,
    @InjectModel(Organization.name) private readonly orgs: Model<any>,
    private readonly members: MembersService,
  ) {}

  private oid(id: string, what: string) {
    if (!id || !Types.ObjectId.isValid(id)) throw new BadRequestException(`Invalid ${what}.`);
    return new Types.ObjectId(id);
  }

  private async org(organizationId: string): Promise<Lean> {
    const o = (await this.orgs.findOne({ _id: this.oid(organizationId, 'organization ID'), status: 'active' }).select('category organizationType features').lean().exec()) as Lean | null;
    if (!o) throw new NotFoundException('Organization not found.');
    return o;
  }

  async canManage(organizationId: string, userId?: string | null): Promise<boolean> {
    if (!userId || !Types.ObjectId.isValid(userId)) return false;
    if (await this.members.isAdmin(organizationId, userId)) return true;
    return this.members.hasPermission(organizationId, userId, ChurchPermission.UpdateOrganization);
  }

  private async isMember(organizationId: string, userId?: string | null) {
    if (!userId || !Types.ObjectId.isValid(userId)) return false;
    const m = await this.members.getMembershipOrNull(organizationId, userId);
    return Boolean(m && m.status === MembershipStatus.Active);
  }

  private view(i: Lean) {
    return {
      id: String(i._id),
      kind: i.kind,
      title: i.title,
      fields: i.fields ?? {},
      status: i.status,
      visibility: i.visibility,
      order: i.order ?? 0,
      updatedAt: i.updatedAt ?? null,
    };
  }

  /** The category configuration as it applies to this organization (kinds and tools turned on). */
  async config(organizationId: string) {
    const o = await this.org(organizationId);
    const category = categoryOfOrganization(o);
    const features = featuresOf(o);
    const def = categoryDef(category);
    return { category, features, kinds: def.kinds.filter((k) => features.includes(k.feature)).map((k) => k.kind) };
  }

  async list(organizationId: string, query: { kind?: string }, userId?: string | null) {
    const o = await this.org(organizationId);
    const category = categoryOfOrganization(o);
    const features = featuresOf(o);
    const manager = await this.canManage(organizationId, userId);
    const allowed = categoryDef(category).kinds.filter((k) => manager || features.includes(k.feature)).map((k) => k.kind);
    const kinds = query.kind ? allowed.filter((k) => k === query.kind) : allowed;
    if (!kinds.length) return { category, manager, items: [] };
    const filter: Lean = { organizationId: o._id, kind: { $in: kinds } };
    if (!manager) {
      filter.status = 'published';
      filter.visibility = (await this.isMember(organizationId, userId)) ? { $in: ['public', 'members'] } : 'public';
    }
    const rows = (await this.items.find(filter).sort({ kind: 1, order: 1, createdAt: -1 }).limit(MAX_PER_KIND * 4).lean().exec()) as Lean[];
    return { category, manager, items: rows.map((r) => this.view(r)) };
  }

  private clean(category: string, input: OrgItemInput, requireAll: boolean, kindName: string) {
    const kind = kindDef(category, kindName);
    if (!kind) throw new BadRequestException('This kind of record is not available for this organization.');
    const out: Lean = {};
    if (input.title !== undefined || requireAll) {
      const title = String(input.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
      if (!title) throw new BadRequestException(`${kind.titleLabel} is required.`);
      out.title = title;
    }
    if (input.fields !== undefined || requireAll) out.fields = cleanItemFields(kind, input.fields ?? {}, true);
    if (input.status !== undefined) {
      if (!['published', 'draft'].includes(String(input.status))) throw new BadRequestException('Invalid status.');
      out.status = input.status;
    }
    if (input.visibility !== undefined) {
      if (!['public', 'members'].includes(String(input.visibility))) throw new BadRequestException('Invalid visibility.');
      out.visibility = input.visibility;
    }
    if (input.order !== undefined) {
      const n = Number(input.order);
      if (!Number.isFinite(n)) throw new BadRequestException('Invalid order.');
      out.order = Math.max(-100000, Math.min(100000, Math.round(n)));
    }
    return { kind, out };
  }

  async create(organizationId: string, input: OrgItemInput, userId: string) {
    if (!(await this.canManage(organizationId, userId))) throw new ForbiddenException('Only administrators can manage these records.');
    const o = await this.org(organizationId);
    const category = categoryOfOrganization(o);
    const { kind, out } = this.clean(category, input, true, String(input.kind ?? ''));
    if (!featuresOf(o).includes(kind.feature)) throw new BadRequestException(`Turn on “${categoryDef(category).features.find((f) => f.key === kind.feature)?.label ?? kind.plural}” in Website & features first.`);
    if ((await this.items.countDocuments({ organizationId: o._id, kind: kind.kind }).exec()) >= MAX_PER_KIND) throw new BadRequestException(`At most ${MAX_PER_KIND} ${kind.plural.toLowerCase()}.`);
    const doc = await this.items.create({
      organizationId: o._id,
      category,
      kind: kind.kind,
      status: 'published',
      visibility: kind.publicDefault ? 'public' : 'members',
      order: 0,
      ...out,
      createdBy: this.oid(userId, 'user'),
    });
    return this.view((doc as any).toObject ? (doc as any).toObject() : doc);
  }

  private async own(organizationId: string, itemId: string) {
    const o = await this.org(organizationId);
    const item = (await this.items.findOne({ _id: this.oid(itemId, 'record ID'), organizationId: o._id }).lean().exec()) as Lean | null;
    if (!item) throw new NotFoundException('Record not found.');
    return { o, item };
  }

  async update(organizationId: string, itemId: string, input: OrgItemInput, userId: string) {
    if (!(await this.canManage(organizationId, userId))) throw new ForbiddenException('Only administrators can manage these records.');
    const { o, item } = await this.own(organizationId, itemId);
    const { out } = this.clean(categoryOfOrganization(o), { ...input, kind: undefined }, false, item.kind);
    await this.items.updateOne({ _id: item._id }, { $set: { ...out, updatedBy: this.oid(userId, 'user') } }).exec();
    return this.view((await this.items.findOne({ _id: item._id }).lean().exec()) as Lean);
  }

  async remove(organizationId: string, itemId: string, userId: string) {
    if (!(await this.canManage(organizationId, userId))) throw new ForbiddenException('Only administrators can manage these records.');
    const { item } = await this.own(organizationId, itemId);
    await this.items.deleteOne({ _id: item._id }).exec();
    return { deleted: true };
  }

  /** Counts per kind for the administration dashboard. */
  async counts(organizationId: string, userId: string) {
    if (!(await this.canManage(organizationId, userId))) throw new ForbiddenException('Only administrators can see these figures.');
    const o = await this.org(organizationId);
    const def = categoryDef(categoryOfOrganization(o));
    const out: Record<string, { total: number; published: number }> = {};
    for (const k of def.kinds) {
      const [total, published] = await Promise.all([
        this.items.countDocuments({ organizationId: o._id, kind: k.kind }).exec(),
        this.items.countDocuments({ organizationId: o._id, kind: k.kind, status: 'published' }).exec(),
      ]);
      out[k.kind] = { total: Number(total), published: Number(published) };
    }
    return out;
  }
}
