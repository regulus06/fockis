/**
 * connect.service.ts — Fockis Connect (public visitor registration).
 *
 *   publicForm()   the organization's published form (no sign-in)
 *   submit()       one visit record per registration; visitor profile matched
 *                  only on exact email / phone (or the signed-in account)
 *   listVisits() / listVisitors() / visitor() / summary()   staff (view_members)
 *   settings() / updateSettings()                            staff (manage_settings)
 *
 * Spam protection: a signed form token (the form must have been opened at
 * least 2 seconds and at most 12 hours before), a hidden honeypot field, rate
 * limiting in the controller, and a duplicate key (same person, same day,
 * same 10 minutes → the same record is returned, not a second one).
 */

import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { Connection, Model, Types } from 'mongoose';

import { Organization, OrganizationDocument } from '../organizations/schemas/organization.schema';
import { Branch } from '../branches/schemas/branch.schema';
import { Membership, MembershipDocument } from '../members/schemas/membership.schema';
import { MembersService } from '../members/services/members.service';
import { ChurchPermission } from '../enums/permission.enum';
import { MembershipStatus } from '../enums/membership-status.enum';
import { NotificationsService } from '../../notifications/notifications.service';
import { buildTemplate, categoryOf, isShown, type ConnectField, type ConnectTemplate } from './connect-templates';
import { PublicScheduleService } from '../schedules/schedules-public.service';
import {
  CONNECT_SOURCES,
  ConnectSettings,
  ConnectSettingsDocument,
  type ConnectAnswer,
  type ConnectSource,
  Visitor,
  VisitorDocument,
  VisitorVisit,
  VisitorVisitDocument,
} from './connect.schemas';

const ADMIN_ROLES = ['administrator', 'pastor_director'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9 ().-]{6,25}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;
const TOKEN_MIN_MS = 2_000;
const TOKEN_MAX_MS = 12 * 60 * 60 * 1000;
const DEDUPE_WINDOW_MS = 10 * 60 * 1000;
/** Visits can be registered for today, or up to 30 days back (late cards). */
const BACKDATE_DAYS = 30;

type Lean = Record<string, any>;

export interface SubmitMeta {
  userId?: string;
  ip?: string;
}

function secret(): string {
  return process.env.CONNECT_FORM_SECRET || process.env.JWT_SECRET || 'fockis-connect-dev-secret';
}

/** Today (YYYY-MM-DD) in a time zone; UTC when the zone is unknown. */
export function dayIn(timeZone: string, at = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

export function shiftDay(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function issueFormToken(organizationId: string, now = Date.now()): string {
  const t = Math.floor(now / 1000).toString(36);
  const sig = createHmac('sha256', secret()).update(`connect|${organizationId}|${t}`).digest('base64url').slice(0, 22);
  return `${t}.${sig}`;
}

/** "ok", or why the token is refused. */
export function checkFormToken(token: unknown, organizationId: string, now = Date.now()): 'ok' | 'invalid' | 'too_fast' | 'expired' {
  const [t, sig] = String(token ?? '').split('.');
  if (!t || !sig) return 'invalid';
  const expected = createHmac('sha256', secret()).update(`connect|${organizationId}|${t}`).digest('base64url').slice(0, 22);
  const a = Buffer.from(expected);
  const b = Buffer.from(sig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return 'invalid';
  const issued = parseInt(t, 36) * 1000;
  if (!Number.isFinite(issued)) return 'invalid';
  if (now - issued < TOKEN_MIN_MS) return 'too_fast';
  if (now - issued > TOKEN_MAX_MS) return 'expired';
  return 'ok';
}

const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');

export interface CleanAnswers {
  values: Record<string, unknown>;
  responses: ConnectAnswer[];
  privateResponses: ConnectAnswer[];
}

/**
 * Validate answers against the form. Hidden / conditional-off fields are
 * dropped; unknown keys are ignored. Branch and service options are checked
 * by the caller (they come from the database).
 */
export function validateAnswers(
  template: ConnectTemplate,
  raw: Record<string, unknown>,
  context: { today: string; branchIds: Set<string>; services: (branchId: string) => string[] },
): CleanAnswers {
  const values: Record<string, unknown> = {};
  const responses: ConnectAnswer[] = [];
  const privateResponses: ConnectAnswer[] = [];
  const answers = raw ?? {};

  for (const field of template.fields) {
    if (field.type === 'heading' || field.type === 'info') continue;
    if (!isShown(field, answers)) continue;
    const required = field.mode === 'required';
    const v = answers[field.id];
    let value: unknown;
    let display = '';
    const fail = (why: string): never => {
      throw new BadRequestException(`${field.label}: ${why}`);
    };

    switch (field.type) {
      case 'text':
      case 'textarea': {
        const s = str(v, field.max ?? (field.type === 'textarea' ? 1000 : 120));
        if (s) value = display = s;
        break;
      }
      case 'email': {
        const s = str(v, field.max ?? 160).toLowerCase();
        if (s && !EMAIL.test(s)) fail('enter a valid email address.');
        if (s) value = display = s;
        break;
      }
      case 'phone': {
        const s = str(v, field.max ?? 40);
        if (s && !PHONE.test(s)) fail('enter a valid phone number.');
        if (s) value = display = s;
        break;
      }
      case 'number': {
        if (v !== undefined && v !== null && v !== '') {
          const n = Number(v);
          if (!Number.isInteger(n)) fail('enter a whole number.');
          if (field.min !== undefined && n < field.min) fail(`the minimum is ${field.min}.`);
          if (field.max !== undefined && n > field.max) fail(`the maximum is ${field.max}.`);
          value = n;
          display = String(n);
        }
        break;
      }
      case 'date': {
        const s = str(v, 10);
        if (s) {
          if (!DATE.test(s)) fail('choose a date.');
          if (field.id === 'visitDate') {
            if (s > shiftDay(context.today, 1)) fail('the visit date can\'t be in the future.');
            if (s < shiftDay(context.today, -BACKDATE_DAYS)) fail(`choose a date within the last ${BACKDATE_DAYS} days.`);
          }
          value = display = s;
        }
        break;
      }
      case 'time': {
        const s = str(v, 5);
        if (s && !TIME.test(s)) fail('choose a time.');
        if (s) value = display = s;
        break;
      }
      case 'select':
      case 'radio': {
        const s = str(v, 60);
        if (s) {
          const opt = field.options?.find((o) => o.value === s);
          if (!opt) fail('choose one of the options.');
          value = s;
          display = opt!.label;
        }
        break;
      }
      case 'checkboxes': {
        const list = Array.isArray(v) ? [...new Set(v.map((x) => String(x)))] : [];
        const labels: string[] = [];
        for (const item of list) {
          const opt = field.options?.find((o) => o.value === item);
          if (!opt) fail('choose from the options.');
          labels.push(opt!.label);
        }
        if (list.length) {
          value = list;
          display = labels.join(', ');
        }
        break;
      }
      case 'country': {
        const s = str(v, 2).toUpperCase();
        if (s && !/^[A-Z]{2}$/.test(s)) fail('choose a country.');
        if (s) value = display = s;
        break;
      }
      case 'branch': {
        const s = str(v, 24);
        if (s) {
          if (!context.branchIds.has(s)) fail('choose one of the locations.');
          value = s;
          display = s; // replaced with the branch name by the caller
        }
        break;
      }
      case 'service': {
        const s = str(v, 120);
        if (s) {
          const branchId = typeof answers.branchId === 'string' ? answers.branchId : '';
          const allowed = context.services(branchId);
          if (!allowed.includes(s)) fail('choose one of the listed services.');
          value = display = s;
        }
        break;
      }
      case 'consent': {
        value = v === true || v === 'true';
        display = value ? 'Yes' : 'No';
        if (required && !value) fail('please confirm.');
        break;
      }
    }

    const empty = value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
    if (required && empty) throw new BadRequestException(`${field.label} is required.`);
    if (empty) continue;
    values[field.id] = value;
    if (field.type === 'consent') continue; // stored as its own flag
    (field.sensitive ? privateResponses : responses).push({ id: field.id, label: field.label, value: display });
  }

  return { values, responses, privateResponses };
}

@Injectable()
export class ConnectService {
  private readonly logger = new Logger(ConnectService.name);

  constructor(
    @InjectModel(ConnectSettings.name) private readonly settingsModel: Model<ConnectSettingsDocument>,
    @InjectModel(Visitor.name) private readonly visitorModel: Model<VisitorDocument>,
    @InjectModel(VisitorVisit.name) private readonly visitModel: Model<VisitorVisitDocument>,
    @InjectModel(Organization.name) private readonly organizationModel: Model<OrganizationDocument>,
    @InjectModel(Branch.name) private readonly branchModel: Model<any>,
    @InjectModel(Membership.name) private readonly membershipModel: Model<MembershipDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly members: MembersService,
    private readonly notifications: NotificationsService,
    /** Invitations & Recognition listens for registrations that came through an invitation. */
    @Optional() private readonly events?: EventEmitter2,
    /** Services & Schedules: the published services a visitor can say they attend. */
    @Optional() private readonly schedule?: PublicScheduleService,
  ) {}

  /* ------------------------------------------------------------ helpers */

  private oid(id: string, what: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(id)) throw new BadRequestException(`Invalid ${what}.`);
    return new Types.ObjectId(id);
  }

  private async organization(organizationId: string): Promise<Lean> {
    const org = (await this.organizationModel
      .findById(this.oid(organizationId, 'organization ID'))
      .select('name organizationType status logoUrl bannerUrl bannerMediaType tagline createdByUserId contact')
      .lean()
      .exec()) as Lean | null;
    if (!org) throw new NotFoundException('Organization not found.');
    return org;
  }

  private async preferences(orgId: Types.ObjectId): Promise<Lean | null> {
    const Prefs = this.connection.models['OrganizationPreferences'];
    if (!Prefs) return null;
    return (await Prefs.findOne({ organizationId: orgId }).select('timeZone allowMembershipRequests').lean().exec()) as Lean | null;
  }

  private async settingsFor(orgId: Types.ObjectId): Promise<Lean> {
    const s = (await this.settingsModel.findOne({ organizationId: orgId }).lean().exec()) as Lean | null;
    return {
      enabled: s?.enabled !== false,
      showButton: s?.showButton !== false,
      buttonLabel: s?.buttonLabel ?? '',
      buttonColor: s?.buttonColor ?? '',
      buttonPosition: s?.buttonPosition === 'floating' ? 'floating' : 'hero',
      title: s?.title ?? '',
      welcomeMessage: s?.welcomeMessage ?? '',
      confirmationMessage: s?.confirmationMessage ?? '',
      membershipEnabled: s?.membershipEnabled !== false,
      fieldModes: (s?.fieldModes && typeof s.fieldModes === 'object' ? s.fieldModes : {}) as Record<string, string>,
      formVersion: Number(s?.formVersion ?? 1) || 1,
      saved: Boolean(s),
    };
  }

  private async branches(orgId: Types.ObjectId): Promise<{ id: string; name: string; services: string[]; timeZone: string }[]> {
    const rows = (await this.branchModel
      .find({ organizationId: orgId })
      .select('name serviceTimes timezone isMainLocation')
      .sort({ isMainLocation: -1, name: 1 })
      .limit(100)
      .lean()
      .exec()) as Lean[];
    return rows.map((b) => ({
      id: String(b._id),
      name: String(b.name ?? ''),
      services: (Array.isArray(b.serviceTimes) ? b.serviceTimes : []).map((s: unknown) => String(s).trim()).filter(Boolean).slice(0, 30),
      timeZone: String(b.timezone ?? ''),
    }));
  }

  private assertOpen(org: Lean, settings: Lean) {
    if (String(org.status ?? 'active') !== 'active') throw new ForbiddenException('This organization is not accepting visitor registrations right now.');
    if (!settings.enabled) throw new ForbiddenException('Visitor registration is turned off for this organization.');
  }

  private template(org: Lean, settings: Lean): ConnectTemplate {
    const t = buildTemplate(String(org.organizationType ?? ''), String(org.name ?? 'us'), settings.fieldModes);
    return {
      ...t,
      title: settings.title || t.title,
      welcome: settings.welcomeMessage || t.welcome,
      confirmation: settings.confirmationMessage || t.confirmation,
      buttonLabel: settings.buttonLabel || t.buttonLabel,
    };
  }

  /* ------------------------------------------------------- public: button */

  /** What the public page needs to show the visitor button (no personal data). */
  async publicButton(organizationId: string) {
    const org = await this.organization(organizationId);
    const settings = await this.settingsFor(org._id);
    const t = this.template(org, settings);
    const prefs = await this.preferences(org._id);
    return {
      enabled: settings.enabled && String(org.status ?? 'active') === 'active',
      showButton: settings.showButton,
      label: t.buttonLabel,
      color: COLOR.test(settings.buttonColor) ? settings.buttonColor : '',
      position: settings.buttonPosition,
      category: t.category,
      membershipLabel: t.membershipLabel,
      membershipOpen: settings.membershipEnabled && prefs?.allowMembershipRequests !== false,
    };
  }

  /* --------------------------------------------------------- public: form */

  async publicForm(organizationId: string, query: { branch?: string; service?: string; source?: string; occurrence?: string }) {
    const org = await this.organization(organizationId);
    const settings = await this.settingsFor(org._id);
    this.assertOpen(org, settings);
    const t = this.template(org, settings);
    const branches = await this.branches(org._id);
    const prefs = await this.preferences(org._id);

    // QR / link preselection, checked against the database.
    const branch = query.branch && branches.find((b) => b.id === query.branch) ? query.branch : branches.length === 1 ? branches[0].id : '';
    const branchInfo = branches.find((b) => b.id === branch);
    const allServices = [...new Set(branches.flatMap((b) => b.services))];
    const service = query.service && (branchInfo ? branchInfo.services : allServices).includes(query.service) ? query.service : '';
    const timeZone = branchInfo?.timeZone || String(prefs?.timeZone ?? '') || 'UTC';
    const source: ConnectSource = (CONNECT_SOURCES as readonly string[]).includes(String(query.source)) && query.source !== 'admin' ? (query.source as ConnectSource) : 'link';

    const hasBranches = branches.length > 0;
    const hasServices = allServices.length > 0;
    const fields = t.fields.filter((f) => {
      if (f.type === 'branch') return branches.length > 1;
      if (f.type === 'service') return hasServices;
      return f.mode !== 'hidden';
    });

    // Published services happening today (Services & Schedules), checked by the server on submit.
    const occurrences = this.schedule ? await this.schedule.choosable(organizationId, null, { date: dayIn(timeZone), branch: branch || undefined }).catch(() => []) : [];
    const occurrenceId = typeof (query as Lean).occurrence === 'string' && occurrences.some((o) => o.id === (query as Lean).occurrence) ? String((query as Lean).occurrence) : '';

    return {
      organization: {
        id: String(org._id),
        name: String(org.name ?? ''),
        type: String(org.organizationType ?? ''),
        logoUrl: org.logoUrl || null,
        bannerUrl: org.bannerMediaType === 'video' ? null : org.bannerUrl || null,
        tagline: String(org.tagline ?? ''),
      },
      category: t.category,
      title: t.title,
      welcome: t.welcome,
      submitLabel: t.submitLabel,
      membershipLabel: t.membershipLabel,
      formVersion: settings.formVersion,
      fields,
      branches: hasBranches ? branches.map((b) => ({ id: b.id, name: b.name, services: b.services })) : [],
      preselect: { branchId: branch, service, visitDate: dayIn(timeZone), occurrenceId },
      occurrences,
      today: dayIn(timeZone),
      timeZone,
      source,
      formToken: issueFormToken(String(org._id)),
      privacyNotice: `${String(org.name ?? 'This organization')} uses your answers only to welcome you and follow up on your visit. Contact consent is optional. You can ask them to correct or delete your information.`,
    };
  }

  /* ------------------------------------------------------- public: submit */

  async submit(organizationId: string, body: Lean, meta: SubmitMeta) {
    const org = await this.organization(organizationId);
    const settings = await this.settingsFor(org._id);
    this.assertOpen(org, settings);

    // Bots: the hidden field must be empty and the form must have been open a moment.
    if (str(body?.website, 200)) throw new BadRequestException('Your registration could not be sent.');
    const token = checkFormToken(body?.formToken, String(org._id));
    if (token === 'too_fast') throw new BadRequestException('That was quick — please check your answers and send again.');
    if (token !== 'ok') throw new BadRequestException('This form has expired. Reload the page and send it again.');

    const t = this.template(org, settings);
    const branches = await this.branches(org._id);
    const prefs = await this.preferences(org._id);
    const answersIn = (body?.answers && typeof body.answers === 'object' ? body.answers : {}) as Lean;
    const branchIdIn = typeof answersIn.branchId === 'string' ? answersIn.branchId : '';
    const branchInfo = branches.find((b) => b.id === branchIdIn);
    const timeZone = branchInfo?.timeZone || String(prefs?.timeZone ?? '') || 'UTC';
    const today = dayIn(timeZone);

    // Only show the branch / service questions the form actually offered.
    const offered: ConnectTemplate = {
      ...t,
      fields: t.fields.filter((f: ConnectField) => (f.type === 'branch' ? branches.length > 1 : f.type === 'service' ? branches.some((b) => b.services.length) : true)),
    };
    const clean = validateAnswers(offered, answersIn, {
      today,
      branchIds: new Set(branches.map((b) => b.id)),
      services: (branchId) => {
        const b = branches.find((x) => x.id === branchId);
        return b ? b.services : [...new Set(branches.flatMap((x) => x.services))];
      },
    });

    // Single-location organizations: the visit is at that location.
    const branchId = (clean.values.branchId as string) || (branches.length === 1 ? branches[0].id : '');
    const branch = branches.find((b) => b.id === branchId);
    if (branch) {
      const r = clean.responses.find((x) => x.id === 'branchId');
      if (r) r.value = branch.name;
    }

    const firstName = String(clean.values.firstName ?? '');
    const lastName = String(clean.values.lastName ?? '');
    const email = String(clean.values.email ?? '');
    const phone = String(clean.values.phone ?? '');
    const phoneKey = phone.replace(/\D/g, '');
    const consent = clean.values.contactConsent === true;
    const source: ConnectSource = (CONNECT_SOURCES as readonly string[]).includes(String(body?.source)) && body?.source !== 'admin' ? (body.source as ConnectSource) : 'link';
    const visitDate = String(clean.values.visitDate ?? today);
    const now = new Date();

    // The service occurrence the visitor attends (published, same day, same location).
    let occurrence: Lean | null = null;
    const occIn = str(body?.serviceOccurrenceId, 40);
    if (occIn && this.schedule) {
      occurrence = await this.schedule.resolveChoice(String(org._id), occIn, meta.userId ?? null);
      if (!occurrence) throw new BadRequestException('That service is no longer available. Choose another one.');
      if (occurrence.date !== visitDate) throw new BadRequestException('The service you chose takes place on another day.');
      if (occurrence.branchId && branch && String(occurrence.branchId) !== branch.id) throw new BadRequestException('The service you chose takes place at another location.');
    }
    const serviceLabel = String(clean.values.service ?? '') || String(occurrence?.name ?? '');

    // Duplicate key: the same person (contact, or name + network) on the same day within 10 minutes.
    const who = email || (phoneKey ? `tel:${phoneKey}` : meta.userId ? `user:${meta.userId}` : `name:${firstName.toLowerCase()}|${lastName.toLowerCase()}|${sha(meta.ip ?? '')}`);
    const dedupeKey = sha(`${String(org._id)}|${who}|${visitDate}|${Math.floor(now.getTime() / DEDUPE_WINDOW_MS)}`);

    const existing = (await this.visitModel.findOne({ organizationId: org._id, dedupeKey }).select('reference').lean().exec()) as Lean | null;
    if (existing) return this.confirmation(org, t, settings, prefs, String(existing.reference), clean.values, true);

    // Visitor profile: signed-in account, else exact email, else exact phone. Never by name.
    const userOid = meta.userId && Types.ObjectId.isValid(meta.userId) ? new Types.ObjectId(meta.userId) : null;
    const or: Lean[] = [];
    if (userOid) or.push({ userId: userOid });
    if (email) or.push({ email });
    if (phoneKey) or.push({ phoneKey });
    let visitor = or.length ? await this.visitorModel.findOne({ organizationId: org._id, $or: or }).exec() : null;
    let createdVisitor = false;
    if (!visitor) {
      visitor = await this.visitorModel.create({
        organizationId: org._id,
        userId: userOid,
        firstName,
        lastName,
        email,
        phone,
        phoneKey,
        country: String(clean.values.country ?? ''),
        city: String(clean.values.city ?? ''),
        contactConsent: consent,
        contactConsentAt: consent ? now : null,
      });
      createdVisitor = true;
    }

    const interests = Array.isArray(clean.values.interests) ? (clean.values.interests as string[]) : [];
    const purposeAnswer = clean.responses.find((r) => r.id === 'purpose');
    let reference = '';
    let visitId = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      reference = randomBytes(5).toString('base64url').replace(/[-_]/g, 'X').toUpperCase().slice(0, 7);
      try {
        const createdVisit = await this.visitModel.create({
          organizationId: org._id,
          visitorId: visitor._id,
          reference,
          branchId: branch ? new Types.ObjectId(branch.id) : null,
          branchName: branch?.name ?? '',
          service: serviceLabel,
          serviceOccurrenceId: occurrence?._id ?? null,
          visitDate,
          submittedAt: now,
          timeZone,
          purpose: purposeAnswer?.value ?? '',
          firstTime: clean.values.firstTime === 'yes' ? true : clean.values.firstTime === 'no' ? false : null,
          source,
          formVersion: settings.formVersion,
          category: t.category,
          responses: clean.responses,
          privateResponses: clean.privateResponses,
          contactConsent: consent,
          interests,
          guests: Number(clean.values.guests ?? clean.values.familyCount ?? 0) || 0,
          dedupeKey,
        });
        visitId = createdVisit?._id ? String(createdVisit._id) : '';
        break;
      } catch (err: any) {
        if (err?.code !== 11000) throw err;
        // Same registration sent twice at the same moment: return the first one.
        const dup = (await this.visitModel.findOne({ organizationId: org._id, dedupeKey }).select('reference').lean().exec()) as Lean | null;
        if (dup) {
          if (createdVisitor) await this.visitorModel.deleteOne({ _id: visitor._id, visitCount: 0 }).exec();
          return this.confirmation(org, t, settings, prefs, String(dup.reference), clean.values, true);
        }
        if (attempt === 2) throw err; // reference collision three times: give up
      }
    }

    // Profile: count the visit; fill in blanks only (an unverified form never overwrites details).
    const fill: Lean = {};
    if (!visitor.lastName && lastName) fill.lastName = lastName;
    if (!visitor.email && email) fill.email = email;
    if (!visitor.phone && phone) {
      fill.phone = phone;
      fill.phoneKey = phoneKey;
    }
    if (!visitor.userId && userOid) fill.userId = userOid;
    if (!visitor.firstVisitAt) fill.firstVisitAt = now;
    if (consent && !visitor.contactConsent) {
      fill.contactConsent = true;
      fill.contactConsentAt = now;
    }
    await this.visitorModel
      .updateOne(
        { _id: visitor._id },
        { $inc: { visitCount: 1 }, $max: { lastVisitAt: now }, ...(Object.keys(fill).length ? { $set: fill } : {}) },
      )
      .exec();

    void this.notifyStaff(org, `${firstName} ${lastName}`.trim(), clean.values.firstTime === 'yes', branch?.name ?? '');

    // Invitation attribution (handled by Invitations & Recognition; never blocks the registration).
    const invite = str(body?.invite, 64);
    const inviteCode = String(clean.values.inviteCode ?? '');
    if ((invite || inviteCode) && this.events) {
      this.events.emit('invitations.connect.registered', {
        organizationId: String(org._id),
        visitorId: String(visitor._id),
        visitId,
        email,
        name: `${firstName} ${lastName}`.trim(),
        userId: meta.userId ?? null,
        invite: invite || null,
        inviteCode: inviteCode || null,
        inviteRecipient: str(body?.inviteRecipient, 64) || null,
        branchId: branch?.id ?? null,
        service: serviceLabel,
        firstTime: clean.values.firstTime === 'yes' ? true : clean.values.firstTime === 'no' ? false : null,
        source,
        ip: meta.ip,
      });
    }

    return this.confirmation(org, t, settings, prefs, reference, clean.values, false);
  }

  private confirmation(org: Lean, t: ConnectTemplate, settings: Lean, prefs: Lean | null, reference: string, values: Record<string, unknown>, duplicate: boolean) {
    const id = String(org._id);
    const base = `/organizations/${encodeURIComponent(id)}`;
    const membershipOpen = settings.membershipEnabled && prefs?.allowMembershipRequests !== false;
    const interests = Array.isArray(values.interests) ? (values.interests as string[]) : [];
    const actions: { kind: string; label: string; href: string }[] = [{ kind: 'home', label: 'Return to organization page', href: base }];
    if (membershipOpen) actions.push({ kind: 'membership', label: t.membershipLabel, href: `${base}/join` });
    if (t.category === 'faith') actions.push({ kind: 'plan', label: 'Plan another visit', href: `${base}/visit` });
    actions.push({ kind: 'events', label: 'View upcoming events', href: `${base}#events` });
    actions.push({ kind: 'contact', label: 'Contact us', href: `${base}#contact` });
    return {
      received: true,
      duplicate,
      reference,
      organizationName: String(org.name ?? ''),
      title: 'Registration received',
      message: t.confirmation,
      membershipInterest: membershipOpen && interests.includes('membership'),
      membershipLabel: t.membershipLabel,
      actions,
    };
  }

  private async notifyStaff(org: Lean, name: string, firstTime: boolean, branchName: string) {
    try {
      const filter: Lean = {
        organizationId: org._id,
        status: MembershipStatus.Active,
        $or: [{ role: { $in: ADMIN_ROLES } }, { permissions: ChurchPermission.ViewMembers }],
      };
      const staff = (await this.membershipModel.find(filter).select('userId').limit(50).lean().exec()) as Lean[];
      const ids = new Set(staff.map((m) => String(m.userId ?? '')).filter((x) => Types.ObjectId.isValid(x)));
      if (org.createdByUserId) ids.add(String(org.createdByUserId));
      const title = firstTime ? 'New first-time visitor' : 'New visitor registration';
      const message = `${name || 'A visitor'} registered a visit${branchName ? ` at ${branchName}` : ''}.`;
      for (const recipientId of ids) {
        await this.notifications
          .create({
            recipientId,
            type: 'SYSTEM',
            title,
            message,
            entityId: String(org._id),
            entityType: 'organization_visitor',
            link: `/organizations/${encodeURIComponent(String(org._id))}/admin/connect`,
          } as any)
          .catch((e: unknown) => this.logger.warn(`Visitor notification not sent: ${String(e)}`));
      }
    } catch (e) {
      this.logger.warn(`Visitor notifications failed: ${String(e)}`);
    }
  }

  /* ---------------------------------------------------------------- staff */

  private async canSeePrivate(organizationId: string, userId: string): Promise<boolean> {
    return this.members.hasPermission(organizationId, userId, ChurchPermission.ViewPrivateMemberInfo).catch(() => false);
  }

  private visitOut(v: Lean, visitor: Lean | undefined, privateOk: boolean) {
    return {
      id: String(v._id),
      reference: v.reference,
      visitorId: String(v.visitorId),
      visitor: visitor
        ? {
            firstName: visitor.firstName,
            lastName: visitor.lastName,
            visitCount: visitor.visitCount ?? 0,
            ...(privateOk ? { email: visitor.email || '', phone: visitor.phone || '' } : {}),
            contactConsent: Boolean(visitor.contactConsent),
          }
        : null,
      branchId: v.branchId ? String(v.branchId) : null,
      branchName: v.branchName || '',
      service: v.service || '',
      visitDate: v.visitDate,
      submittedAt: v.submittedAt,
      purpose: v.purpose || '',
      firstTime: v.firstTime ?? null,
      source: v.source,
      formVersion: v.formVersion ?? 1,
      responses: v.responses ?? [],
      ...(privateOk ? { privateResponses: v.privateResponses ?? [] } : {}),
      contactConsent: Boolean(v.contactConsent),
      interests: v.interests ?? [],
      guests: v.guests ?? 0,
    };
  }

  async listVisits(organizationId: string, userId: string, q: Lean) {
    await this.members.requirePermission(organizationId, userId, ChurchPermission.ViewMembers);
    const orgId = this.oid(organizationId, 'organization ID');
    const privateOk = await this.canSeePrivate(organizationId, userId);
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 20));
    const filter: Lean = { organizationId: orgId };
    if (DATE.test(String(q.from ?? '')) || DATE.test(String(q.to ?? ''))) {
      filter.visitDate = {
        ...(DATE.test(String(q.from ?? '')) ? { $gte: q.from } : {}),
        ...(DATE.test(String(q.to ?? '')) ? { $lte: q.to } : {}),
      };
    }
    if (q.branchId && Types.ObjectId.isValid(String(q.branchId))) filter.branchId = new Types.ObjectId(String(q.branchId));
    if ((CONNECT_SOURCES as readonly string[]).includes(String(q.source))) filter.source = q.source;
    if (q.firstTime === 'yes') filter.firstTime = true;
    if (q.firstTime === 'no') filter.firstTime = false;
    const search = str(q.search, 80);
    if (search) {
      const rx = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
      const ids = await this.visitorModel
        .find({ organizationId: orgId, $or: [{ firstName: rx }, { lastName: rx }, ...(privateOk ? [{ email: rx }, { phone: rx }] : [])] })
        .select('_id')
        .limit(500)
        .lean()
        .exec();
      filter.$or = [{ visitorId: { $in: ids.map((x) => x._id) } }, { reference: search.toUpperCase() }];
    }
    const query = this.visitModel.find(filter).sort({ visitDate: -1, submittedAt: -1 }).skip((page - 1) * pageSize).limit(pageSize);
    if (privateOk) query.select('+privateResponses');
    const [rows, total] = await Promise.all([query.lean().exec() as Promise<Lean[]>, this.visitModel.countDocuments(filter)]);
    const visitors = (await this.visitorModel
      .find({ _id: { $in: rows.map((r) => r.visitorId) } })
      .lean()
      .exec()) as Lean[];
    const byId = new Map(visitors.map((v) => [String(v._id), v]));
    return {
      items: rows.map((r) => this.visitOut(r, byId.get(String(r.visitorId)), privateOk)),
      total,
      page,
      pageSize,
      hasMore: page * pageSize < total,
      canSeePrivate: privateOk,
    };
  }

  async visitor(organizationId: string, userId: string, visitorId: string) {
    await this.members.requirePermission(organizationId, userId, ChurchPermission.ViewMembers);
    const orgId = this.oid(organizationId, 'organization ID');
    const privateOk = await this.canSeePrivate(organizationId, userId);
    const v = (await this.visitorModel.findOne({ _id: this.oid(visitorId, 'visitor ID'), organizationId: orgId }).lean().exec()) as Lean | null;
    if (!v) throw new NotFoundException('Visitor not found.');
    const q = this.visitModel.find({ organizationId: orgId, visitorId: v._id }).sort({ visitDate: -1, submittedAt: -1 }).limit(200);
    if (privateOk) q.select('+privateResponses');
    const visits = (await q.lean().exec()) as Lean[];
    return {
      id: String(v._id),
      firstName: v.firstName,
      lastName: v.lastName,
      ...(privateOk ? { email: v.email || '', phone: v.phone || '', country: v.country || '', city: v.city || '' } : {}),
      visitCount: v.visitCount ?? visits.length,
      firstVisitAt: v.firstVisitAt,
      lastVisitAt: v.lastVisitAt,
      contactConsent: Boolean(v.contactConsent),
      contactConsentAt: v.contactConsentAt,
      hasAccount: Boolean(v.userId),
      visits: visits.map((x) => this.visitOut(x, undefined, privateOk)),
      canSeePrivate: privateOk,
    };
  }

  /**
   * Counts for today, this month, this year and all time, plus a month-by-
   * month list for one year. Dates are visit days in the organization's time
   * zone; nothing is ever reset at the start of a year.
   */
  async summary(organizationId: string, userId: string, year?: string) {
    await this.members.requirePermission(organizationId, userId, ChurchPermission.ViewMembers);
    const orgId = this.oid(organizationId, 'organization ID');
    const prefs = await this.preferences(orgId);
    const today = dayIn(String(prefs?.timeZone ?? '') || 'UTC');
    const y = /^\d{4}$/.test(String(year ?? '')) ? String(year) : today.slice(0, 4);
    const count = (match: Lean) =>
      this.visitModel
        .aggregate<{ visits: number; firstTime: number }>([
          { $match: { organizationId: orgId, ...match } },
          { $group: { _id: null, visits: { $sum: 1 }, firstTime: { $sum: { $cond: [{ $eq: ['$firstTime', true] }, 1, 0] } } } },
        ])
        .exec()
        .then((r) => ({ visits: r[0]?.visits ?? 0, firstTime: r[0]?.firstTime ?? 0 }));
    const [todayC, monthC, yearC, allC, visitors, months] = await Promise.all([
      count({ visitDate: today }),
      count({ visitDate: { $gte: `${today.slice(0, 7)}-01`, $lte: `${today.slice(0, 7)}-31` } }),
      count({ visitDate: { $gte: `${today.slice(0, 4)}-01-01`, $lte: `${today.slice(0, 4)}-12-31` } }),
      count({}),
      this.visitorModel.countDocuments({ organizationId: orgId }),
      this.visitModel
        .aggregate<{ _id: string; visits: number; firstTime: number }>([
          { $match: { organizationId: orgId, visitDate: { $gte: `${y}-01-01`, $lte: `${y}-12-31` } } },
          { $group: { _id: { $substrBytes: ['$visitDate', 0, 7] }, visits: { $sum: 1 }, firstTime: { $sum: { $cond: [{ $eq: ['$firstTime', true] }, 1, 0] } } } },
          { $sort: { _id: 1 } },
        ])
        .exec(),
    ]);
    return {
      today,
      timeZone: String(prefs?.timeZone ?? '') || 'UTC',
      totals: { today: todayC, thisMonth: monthC, thisYear: yearC, allTime: allC },
      visitors,
      year: y,
      months: months.map((m) => ({ month: m._id, visits: m.visits, firstTime: m.firstTime })),
    };
  }

  async getSettings(organizationId: string, userId: string) {
    await this.members.requirePermission(organizationId, userId, ChurchPermission.ViewMembers);
    const org = await this.organization(organizationId);
    const settings = await this.settingsFor(org._id);
    const t = buildTemplate(String(org.organizationType ?? ''), String(org.name ?? ''), {});
    const canEdit = await this.members.hasPermission(organizationId, userId, ChurchPermission.ManageSettings).catch(() => false);
    return {
      ...settings,
      category: categoryOf(String(org.organizationType ?? '')),
      defaults: { title: t.title, welcome: t.welcome, confirmation: t.confirmation, buttonLabel: t.buttonLabel },
      branches: (await this.branches(org._id)).map((b) => ({ id: b.id, name: b.name, services: b.services })),
      canEdit,
    };
  }

  async updateSettings(organizationId: string, userId: string, body: Lean) {
    await this.members.requirePermission(organizationId, userId, ChurchPermission.ManageSettings);
    const orgId = this.oid(organizationId, 'organization ID');
    const current = await this.settingsFor(orgId);
    const set: Lean = { updatedBy: Types.ObjectId.isValid(userId) ? new Types.ObjectId(userId) : null };
    for (const key of ['enabled', 'showButton', 'membershipEnabled'] as const) {
      if (typeof body?.[key] === 'boolean') set[key] = body[key];
    }
    if (typeof body?.buttonLabel === 'string') set.buttonLabel = body.buttonLabel.trim().slice(0, 40);
    if (typeof body?.buttonColor === 'string') {
      const c = body.buttonColor.trim();
      if (c && !COLOR.test(c)) throw new BadRequestException('Button color must look like #2563EB.');
      set.buttonColor = c;
    }
    if (body?.buttonPosition === 'hero' || body?.buttonPosition === 'floating') set.buttonPosition = body.buttonPosition;
    for (const key of ['title', 'welcomeMessage', 'confirmationMessage'] as const) {
      if (typeof body?.[key] === 'string') set[key] = body[key].trim().slice(0, key === 'title' ? 80 : 400);
    }
    let bump = false;
    if (body?.fieldModes && typeof body.fieldModes === 'object') {
      const modes: Record<string, string> = {};
      for (const [k, v] of Object.entries(body.fieldModes as Lean)) {
        if (/^[a-zA-Z]{1,40}$/.test(k) && (v === 'required' || v === 'optional' || v === 'hidden')) modes[k] = v;
      }
      if (JSON.stringify(modes) !== JSON.stringify(current.fieldModes)) {
        set.fieldModes = modes;
        bump = true;
      }
    }
    if (bump) set.formVersion = current.formVersion + 1;
    await this.settingsModel.updateOne({ organizationId: orgId }, { $set: set, $setOnInsert: { organizationId: orgId } }, { upsert: true }).exec();
    return this.getSettings(organizationId, userId);
  }
}
