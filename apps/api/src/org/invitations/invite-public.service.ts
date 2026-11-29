/**
 * PublicInvitationService — what a guest sees and does on /invite/:token,
 * with no Fockis account needed.
 *
 *  - page():      branding, who invited them (as the member allows), the
 *                 destination's real details (event / service / program /
 *                 visit), what to expect, contact & directions, available actions.
 *  - respond():   accept or quick-register (one workflow): visitor profile
 *                 (fill-blank only), invitation record (accepted / registered),
 *                 RSVP details. Never a visit or attendance.
 *  - decline():   personal invitation → that record; shared link → an
 *                 anonymous count on the link (nothing else is affected).
 *  - verify*():   returning visitors prefill their details after an emailed
 *                 one-time code — nothing is revealed before the code is entered.
 *
 * All IDs (organization, member, campaign, destination) come from the token on
 * the server, never from the request.
 */

import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { Model, Types } from 'mongoose';

import { RegistrationMailer, escapeHtml } from '../../events/registrations/registration-mailer';
import { checkFormToken, issueFormToken } from '../connect/connect.service';
import { QUICK_DEFAULTS, QUICK_FIELDS, TOKEN_RE, actionKeys, defaultExpectations, guestKeyOf, scheduledStatus, sha } from './invitations.logic';
import { INVITE_MODELS, type Lean } from './invitations.schemas';
import { InvitationsService } from './invitations.service';
import { InviteStore, iso, str } from './invitations.store';

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
const PHONE_RE = /^\+?[0-9()\s.-]{6,24}$/;
const DAY = 86_400_000;

function addressLine(a: Lean | null | undefined): string {
  if (!a) return '';
  return [a.line1, a.line2, [a.city, a.state, a.postalCode].filter(Boolean).join(' '), a.country].map((x) => String(x ?? '').trim()).filter(Boolean).join(', ');
}

function verifySecret(): string {
  return process.env.INVITE_HASH_SECRET || process.env.JWT_SECRET || 'fockis-invitations';
}

/** Signed proof that someone entered the emailed code for this email (30 minutes). */
export function signVerified(orgId: string, email: string, now = Date.now()): string {
  const exp = Math.floor((now + 30 * 60_000) / 1000).toString(36);
  const sig = createHmac('sha256', verifySecret()).update(`verified|${orgId}|${email}|${exp}`).digest('base64url').slice(0, 24);
  return `${exp}.${sig}`;
}

export function checkVerified(token: unknown, orgId: string, email: string, now = Date.now()): boolean {
  const [exp, sig] = String(token ?? '').split('.');
  if (!exp || !sig || parseInt(exp, 36) * 1000 < now) return false;
  const expected = createHmac('sha256', verifySecret()).update(`verified|${orgId}|${email}|${exp}`).digest('base64url').slice(0, 24);
  return expected.length === sig.length && timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
}

@Injectable()
export class PublicInvitationService {
  constructor(
    private readonly s: InviteStore,
    private readonly invitations: InvitationsService,
    @InjectModel(INVITE_MODELS.otp) private readonly otpModel: Model<any>,
    @Optional() private readonly mailer?: RegistrationMailer,
  ) {}

  /* =============================================================== loading */

  /** The active link and its organization, or a neutral error (never reveals why a token is unknown). */
  private async load(token: string): Promise<{ link: Lean; org: Lean; settings: Lean }> {
    if (!TOKEN_RE.test(token)) throw new NotFoundException('This invitation link is not valid.');
    const link = (await this.s.linkModel.findOne({ token }).lean().exec()) as Lean | null;
    if (!link) throw new NotFoundException('This invitation link is not valid.');
    if (link.revokedAt) throw new NotFoundException({ message: 'This invitation is no longer active.', reason: 'revoked', organizationId: String(link.organizationId) });
    if (link.expiresAt && link.expiresAt <= new Date()) throw new NotFoundException({ message: 'This invitation has expired.', reason: 'expired', organizationId: String(link.organizationId) });
    const Org = this.s.model('Organization');
    const org = Org
      ? ((await Org.findById(link.organizationId).select('name organizationType status logoUrl bannerUrl bannerMediaType tagline description mission contact website createdByUserId').lean().exec()) as Lean | null)
      : null;
    if (!org) throw new NotFoundException('This invitation link is not valid.');
    if (String(org.status ?? 'active') !== 'active') throw new NotFoundException({ message: 'This organization is not accepting guests right now.', reason: 'organization' });
    const settings = await this.s.settings(org._id);
    if (!settings.enabled || (link.kind === 'member' && !settings.memberLinksEnabled)) {
      throw new NotFoundException({ message: 'Invitations are not available for this organization right now.', reason: 'disabled', organizationId: String(org._id) });
    }
    return { link, org, settings };
  }

  private async branches(orgId: Types.ObjectId): Promise<Lean[]> {
    const Branch = this.s.model('Branch');
    return Branch ? ((await Branch.find({ organizationId: orgId }).select('name address contact serviceTimes timezone isMainLocation photoUrl').sort({ isMainLocation: -1, name: 1 }).limit(50).lean().exec()) as Lean[]) : [];
  }

  /** Real details of where the guest is invited (no new records). */
  private async destination(org: Lean, link: Lean, branches: Lean[]): Promise<Lean> {
    const t = link.target ?? { type: 'visitor_form' };
    const branch = (t.branchId && branches.find((b) => String(b._id) === String(t.branchId))) || branches[0] || null;
    const place = branch ? { branch: branch.name, address: addressLine(branch.address), timeZone: branch.timezone || null } : { branch: null, address: '', timeZone: null };
    const now = new Date();

    if (t.type === 'event' && t.eventId) {
      const Event = this.s.model('Event');
      const e = Event ? ((await Event.findById(t.eventId).lean().exec()) as Lean | null) : null;
      if (!e || e.visibility === 'private' || e.isArchived || e.isDraft) return { type: 'unavailable' };
      const reg = (e.registration ?? {}) as Lean;
      const mode = String(reg.mode ?? 'rsvp');
      const tickets = (Array.isArray(reg.ticketTypes) ? reg.ticketTypes : []) as Lean[];
      const prices = tickets.map((x) => Number(x.price) || 0);
      const paid = mode === 'required' && prices.some((p) => p > 0);
      const remaining = typeof e.capacity === 'number' && e.capacity > 0 ? Math.max(0, e.capacity - Number(e.registeredSeats ?? 0)) : null;
      const options: string[] = Array.isArray(reg.attendanceOptions) && reg.attendanceOptions.length ? reg.attendanceOptions : e.isOnline ? ['online'] : ['in_person'];
      let state = 'open';
      if (e.isCancelled) state = 'cancelled';
      else if (e.endDate && new Date(e.endDate) < now) state = 'ended';
      else if (mode === 'required' && reg.opensAt && new Date(reg.opensAt) > now) state = 'not_open';
      else if (mode === 'required' && reg.closesAt && new Date(reg.closesAt) < now) state = 'closed';
      else if (remaining === 0 && !reg.waitlistEnabled) state = 'full';
      return {
        type: 'event',
        title: e.title,
        description: String(e.description ?? '').slice(0, 1200),
        coverUrl: e.coverMediaType === 'video' ? null : e.coverImageUrl || null,
        startDate: iso(e.startDate),
        endDate: iso(e.endDate),
        timeZone: e.timeZone || place.timeZone,
        branch: null,
        location: e.isOnline && !options.includes('in_person') ? '' : e.locationName || '',
        address: e.isOnline && !options.includes('in_person') ? '' : e.address || '',
        online: options.includes('online'),
        inPerson: options.includes('in_person'),
        registration: {
          mode,
          required: mode === 'required',
          paid,
          minPrice: paid ? Math.min(...prices.filter((p) => p > 0)) : 0,
          currency: reg.currency || 'USD',
          allowGuests: Boolean(reg.allowGuests),
          remaining,
          closesAt: iso(reg.closesAt),
          waitlist: Boolean(reg.waitlistEnabled),
        },
        state,
        eventPath: `/events/${encodeURIComponent(String(e._id))}`,
        registerPath: `/events/${encodeURIComponent(String(e._id))}/register`,
      };
    }
    if (t.type === 'service') {
      return { type: 'service', title: t.service || 'Service', description: '', coverUrl: branch?.photoUrl || null, schedule: t.service || '', hours: branch?.serviceTimes ?? [], ...place, online: false, inPerson: true, state: 'open' };
    }
    if (t.type === 'program') {
      const Dept = this.s.model('Department');
      const d = t.departmentId && Dept ? ((await Dept.findOne({ _id: t.departmentId, organizationId: org._id }).select('name description').lean().exec()) as Lean | null) : null;
      return { type: 'program', title: d?.name || 'Our programs', description: String(d?.description ?? '').slice(0, 800), coverUrl: null, hours: branch?.serviceTimes ?? [], ...place, online: false, inPerson: true, state: 'open' };
    }
    if (t.type === 'membership') return { type: 'membership', title: '', description: '', coverUrl: null, ...place, hours: branch?.serviceTimes ?? [], state: 'open' };
    if (t.type === 'custom') {
      let host = '';
      try {
        host = new URL(String(t.url)).host;
      } catch {
        host = '';
      }
      return { type: 'custom', title: '', description: '', url: t.url, host, ...place, hours: [], state: 'open' };
    }
    // General visit / visitor form / public page: visiting hours instead of a date.
    return { type: 'visit', title: '', description: '', coverUrl: branch?.photoUrl || null, hours: branch?.serviceTimes ?? [], ...place, online: false, inPerson: true, state: 'open' };
  }

  /* ================================================================== page */

  async page(token: string, recipient: string | undefined, viewerUserId?: string) {
    const { link, org, settings } = await this.load(token);
    const branches = await this.branches(org._id);
    const dest = await this.destination(org, link, branches);
    const orgId = String(org._id);

    // Inviter: name and photo as the member allows (no contact details, no IDs).
    let inviter: Lean | null = null;
    if (link.membershipId) {
      const card = (await this.s.memberCards(org._id, [link.membershipId])).get(String(link.membershipId));
      if (card) inviter = { name: card.hideName ? this.s.firstName(card.name) : card.name, photoUrl: card.hideName ? null : card.avatarUrl };
    }

    let campaign: Lean | null = null;
    if (link.campaignId) {
      const c = (await this.s.campaignModel.findById(link.campaignId).select('name description coverUrl status startAt endAt visibility').lean().exec()) as Lean | null;
      if (c && c.visibility !== 'private' && !['draft', 'cancelled', 'archived'].includes(c.status)) {
        campaign = { name: c.name, description: c.description || '', coverUrl: c.coverUrl || null, status: scheduledStatus(c.status, c.startAt, c.endAt, new Date()), startAt: iso(c.startAt), endAt: iso(c.endAt) };
      }
    }

    // Personal invitation (?r=): note, greeting, and whether they already answered.
    let personal: Lean | null = null;
    if (recipient && TOKEN_RE.test(recipient)) {
      const r = (await this.s.invitationModel.findOne({ recipientTokenHash: sha(recipient), linkId: link._id }).select('note inviterLabel declinedAt acceptedAt registeredAt').lean().exec()) as Lean | null;
      if (r) {
        const first = this.s.firstName(r.inviterLabel ?? '');
        personal = { note: r.note || '', guestFirstName: first === 'A member' ? '' : first, declined: Boolean(r.declinedAt), responded: Boolean(r.acceptedAt) };
      }
    }

    // Features the page may offer (only what's on).
    const Prefs = this.s.model('OrganizationPreferences');
    const prefs = Prefs ? ((await Prefs.findOne({ organizationId: org._id }).select('allowMembershipRequests').lean().exec()) as Lean | null) : null;
    const Connect = this.s.model('ConnectSettings');
    const connect = Connect ? ((await Connect.findOne({ organizationId: org._id }).select('enabled membershipEnabled').lean().exec()) as Lean | null) : null;
    const Event = this.s.model('Event');
    const Dept = this.s.model('Department');
    const [upcomingEvents, programs] = await Promise.all([
      Event ? Event.countDocuments({ organizationId: org._id, visibility: 'public', isArchived: { $ne: true }, isDraft: { $ne: true }, isCancelled: { $ne: true }, endDate: { $gte: new Date() } }) : 0,
      Dept ? Dept.countDocuments({ organizationId: org._id }) : 0,
    ]);
    const membershipOpen = prefs?.allowMembershipRequests !== false;
    const visitorForm = connect?.enabled !== false;

    const main = branches[0] ?? null;
    const contactAddress = addressLine(main?.address);
    const ev = dest.type === 'event' ? dest : null;
    const keys = actionKeys(org.organizationType, (link.target?.type ?? 'visitor_form') as any, ev ? { required: ev.registration.required, paid: ev.registration.paid, online: ev.online && !ev.inPerson, rsvp: ev.registration.mode === 'rsvp' } : null);
    const quick: Record<string, string> = {};
    for (const f of QUICK_FIELDS) {
      const m = String(settings.quickFields?.[f] ?? QUICK_DEFAULTS[f]);
      quick[f] = ['required', 'optional', 'hidden'].includes(m) ? m : QUICK_DEFAULTS[f];
    }
    if (!(ev?.online && ev?.inPerson)) quick.attendance = 'hidden';

    let viewer: Lean | null = null;
    if (viewerUserId && Types.ObjectId.isValid(viewerUserId)) {
      const User = this.s.model('User');
      const u = User ? ((await User.findById(viewerUserId).select('firstName lastName email').lean().exec()) as Lean | null) : null;
      if (u) viewer = { firstName: u.firstName ?? '', lastName: u.lastName ?? '', email: u.email ?? '' };
    }

    const base = `/organizations/${encodeURIComponent(orgId)}`;
    const visitorPath = `${base}/connect?${new URLSearchParams({ source: 'link', ...(link.target?.branchId ? { branch: String(link.target.branchId) } : {}), ...(link.target?.service ? { service: String(link.target.service) } : {}) }).toString()}`;
    const directions = contactAddress || dest.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(dest.address || contactAddress)}` : null;

    return {
      organization: {
        id: orgId,
        name: org.name,
        logoUrl: org.logoUrl ?? null,
        coverUrl: org.bannerMediaType === 'video' ? null : (org.bannerUrl ?? null),
        tagline: org.tagline ?? '',
        description: String(org.description ?? '').slice(0, 800),
        mission: String(org.mission ?? '').slice(0, 400),
        category: keys.category,
        type: org.organizationType ?? null,
        path: base,
      },
      inviter,
      code: link.code,
      campaign,
      personal,
      purpose: link.target?.type ?? 'visitor_form',
      destination: dest,
      actions: {
        acceptKey: keys.accept,
        membershipKey: keys.membership,
        quickRegistration: !(ev && ev.registration.required),
        visitorForm,
        visitorPath,
        membership: membershipOpen,
        membershipPath: `${base}/join`,
        external: dest.type === 'custom' ? { url: dest.url, host: dest.host } : null,
      },
      whatToExpect: (settings.whatToExpect ?? defaultExpectations(org.organizationType)).filter((x: Lean) => x && x.visible !== false).slice(0, 8),
      explore: {
        events: upcomingEvents > 0 ? `${base}#events` : null,
        programs: programs > 0 ? `${base}#ministries` : null,
        membership: membershipOpen ? `${base}/join` : null,
        about: base,
      },
      contact: {
        phone: org.contact?.phone || main?.contact?.phone || '',
        email: org.contact?.email || main?.contact?.email || '',
        website: org.contact?.website || org.website || '',
        address: contactAddress,
        directions,
      },
      quickFields: quick,
      formToken: issueFormToken(orgId),
      viewer,
      notice: inviter
        ? `If you respond, ${org.name} will know that ${this.s.firstName(inviter.name)} invited you. ${this.s.firstName(inviter.name)} sees ${settings.showGuestNamesToInviters ? 'your first name and ' : ''}whether you registered and attended — never your contact details or answers.`
        : `If you respond, ${org.name} will know you came through this invitation.`,
      // compatibility with the previous page
      destinationLink: this.invitations.destination(orgId, link.target ?? {}),
    };
  }

  /* =============================================================== respond */

  /** Accept or quick-register (same workflow, idempotent). Not a visit, not attendance. */
  async respond(token: string, body: Lean, meta: { ip?: string; userId?: string }) {
    const { link, org, settings } = await this.load(token);
    const orgId = String(org._id);
    if (str(body?.website, 200)) throw new BadRequestException('Your response could not be sent.');
    const ft = checkFormToken(body?.formToken, orgId);
    if (ft === 'too_fast') throw new BadRequestException('That was quick — please check your details and send again.');
    if (ft !== 'ok') throw new BadRequestException('This page has expired. Reload it and send again.');

    const branches = await this.branches(org._id);
    const dest = await this.destination(org, link, branches);
    if (dest.type === 'unavailable') throw new BadRequestException('This invitation is no longer available.');
    if (dest.type === 'event') {
      if (dest.state !== 'open') throw new BadRequestException(dest.state === 'cancelled' ? 'This event was cancelled.' : dest.state === 'ended' ? 'This event has ended.' : dest.state === 'full' ? 'This event is full.' : 'Registration for this event is closed.');
      if (dest.registration.required) throw new BadRequestException('This event needs a registration. Use “Register” to continue.');
    }

    const mode = body?.mode === 'register' ? 'register' : 'accept';
    const quick = (k: string) => String(settings.quickFields?.[k] ?? QUICK_DEFAULTS[k]);
    const firstName = str(body?.firstName, 60);
    const lastName = str(body?.lastName, 60);
    if (!firstName || !lastName) throw new BadRequestException('Enter your first and last name.');
    const email = str(body?.email, 254).toLowerCase();
    const phone = str(body?.phone, 30);
    if (email && !EMAIL_RE.test(email)) throw new BadRequestException('Enter a valid email address.');
    if (phone && !PHONE_RE.test(phone)) throw new BadRequestException('Enter a valid phone number, with the country code (e.g. +1).');
    if (quick('email') === 'required' && !email) throw new BadRequestException('Enter your email address.');
    if (quick('phone') === 'required' && !phone) throw new BadRequestException('Enter your phone number.');
    const guests = quick('guests') === 'hidden' ? 0 : Math.max(0, Math.min(30, Math.floor(Number(body?.guests) || 0)));
    const attendance = dest.online && dest.inPerson && ['in_person', 'online'].includes(body?.attendance) ? body.attendance : dest.online && !dest.inPerson ? 'online' : 'in_person';
    const message = quick('message') === 'hidden' ? '' : str(body?.message, 500);
    const consent = body?.consent === true;
    const phoneKey = phone.replace(/\D/g, '');
    const now = new Date();

    // Visitor profile: signed-in account, exact email or phone — never a name. Fill blanks only.
    const Visitor = this.s.model('Visitor');
    if (!Visitor) throw new BadRequestException('Visitor registration is not available.');
    const userOid = meta.userId && Types.ObjectId.isValid(meta.userId) ? new Types.ObjectId(meta.userId) : null;
    const or: Lean[] = [];
    if (userOid) or.push({ userId: userOid });
    if (email) or.push({ email });
    if (phoneKey) or.push({ phoneKey });
    let visitor = (or.length ? await Visitor.findOne({ organizationId: org._id, $or: or }).lean().exec() : null) as Lean | null;
    if (!visitor && !email && !phoneKey) {
      // No contact at all: one profile per name per network per day (duplicate taps).
      const network = this.s.network(meta.ip);
      const recent = (await this.s.invitationModel
        .findOne({ organizationId: org._id, linkId: link._id, guestName: `${firstName} ${lastName}`, networkKey: network, createdAt: { $gte: new Date(now.getTime() - DAY) } })
        .select('visitorId')
        .lean()
        .exec()) as Lean | null;
      if (recent?.visitorId) visitor = (await Visitor.findById(recent.visitorId).lean().exec()) as Lean | null;
    }
    if (!visitor) {
      visitor = (await Visitor.create({ organizationId: org._id, userId: userOid, firstName, lastName, email, phone, phoneKey, contactConsent: consent, contactConsentAt: consent ? now : null })).toObject();
    } else {
      const fill: Lean = {};
      if (!visitor.lastName && lastName) fill.lastName = lastName;
      if (!visitor.email && email) fill.email = email;
      if (!visitor.phone && phone) Object.assign(fill, { phone, phoneKey });
      if (!visitor.userId && userOid) fill.userId = userOid;
      if (consent && !visitor.contactConsent) Object.assign(fill, { contactConsent: true, contactConsentAt: now });
      if (Object.keys(fill).length) await Visitor.updateOne({ _id: visitor._id }, { $set: fill }).exec();
    }

    if (!visitor) throw new BadRequestException('Your response could not be saved.');
    const before = guestKeyOf({ email, visitorId: String(visitor._id) });
    const already = (await this.s.invitationModel.findOne({ organizationId: org._id, guestKey: before, linkId: link._id, rsvp: { $ne: null } }).select('reference rsvp acceptedAt registeredAt').lean().exec()) as Lean | null;

    const id = await this.invitations.attribute({
      organizationId: orgId,
      token,
      recipient: str(body?.r, 64) || null,
      purpose: link.target?.type ?? 'visitor_form',
      guest: { email, name: `${firstName} ${lastName}`, userId: meta.userId ?? null, visitorId: String(visitor._id) },
      eventId: link.target?.eventId ? String(link.target.eventId) : null,
      branchId: link.target?.branchId ? String(link.target.branchId) : null,
      service: link.target?.service || null,
      network: this.s.network(meta.ip),
      registered: mode === 'register',
    });
    if (!id) throw new BadRequestException('This invitation could not be accepted.');
    const rsvp = { mode, attendance, guests, message, consent, at: now, plannedFor: dest.type === 'event' ? dest.startDate : null };
    const verified = Boolean(email) && checkVerified(body?.verified, orgId, email);
    await this.s.invitationModel
      .updateOne({ _id: new Types.ObjectId(id) }, { $set: { rsvp: { ...rsvp, verified } }, $push: { history: { at: now, action: mode === 'register' ? 'quick_registration' : 'accepted_on_page', note: `${attendance}${verified ? ', returning visitor verified' : ''}` } } })
      .exec();
    const rec = (await this.s.invitationModel.findById(id).select('reference stage').lean().exec()) as Lean;

    if (!already) {
      // Staff: someone responded (details are in the records, not in the notification).
      await this.s.notify(await this.s.staffUserIds(org), {
        title: mode === 'register' ? 'A guest registered from an invitation' : 'A guest accepted an invitation',
        message: `${firstName} ${mode === 'register' ? 'registered' : 'accepted'} through an invitation${dest.title ? ` (${dest.title})` : ''}.`,
        link: `/organizations/${orgId}/admin/invitations/records`,
        entityId: orgId,
        entityType: 'organization_invitation',
      });
      // Guest: a transactional confirmation (never marketing).
      if (email && this.mailer) {
        const when = dest.type === 'event' && dest.startDate ? new Date(dest.startDate).toUTCString() : '';
        const lines = [
          `Hello ${firstName},`,
          '',
          `Thank you for ${mode === 'register' ? 'registering' : 'accepting the invitation'} — ${org.name} looks forward to welcoming you.`,
          dest.title ? `${dest.title}${when ? ` — ${when}` : ''}` : '',
          dest.address ? `Where: ${dest.address}` : '',
          `Reference: ${rec.reference}`,
          '',
          'You will not receive other messages unless you agreed to be contacted.',
        ].filter((l) => l !== undefined);
        void this.mailer
          .send({ to: email, subject: `See you soon — ${org.name}`, text: lines.join('\n'), html: `<p>${lines.filter(Boolean).map(escapeHtml).join('</p><p>')}</p>` })
          .catch(() => false);
      }
    }

    return {
      status: mode === 'register' ? 'registered' : 'accepted',
      alreadyResponded: Boolean(already),
      reference: rec.reference,
      firstName,
      destination: { type: dest.type, title: dest.title, startDate: dest.startDate ?? null, endDate: dest.endDate ?? null, timeZone: dest.timeZone ?? null, location: dest.location || dest.branch || '', address: dest.address || '', online: Boolean(dest.online) && attendance === 'online' },
    };
  }

  /* =============================================================== decline */

  async decline(token: string, body: Lean, ip?: string) {
    const { link } = await this.load(token);
    const reason = str(body?.reason, 300);
    const now = new Date();
    const r = str(body?.r, 64);
    if (r && TOKEN_RE.test(r)) {
      const res = await this.s.invitationModel
        .updateOne(
          { recipientTokenHash: sha(r), linkId: link._id, acceptedAt: null, declinedAt: null },
          { $set: { declinedAt: now, stage: 'declined', lastActivityAt: now, declineReason: reason }, $push: { history: { at: now, action: 'declined', note: reason } } },
        )
        .exec();
      if (res.modifiedCount) return { declined: true };
    }
    // Shared link: an anonymous count (once per network per day). The link keeps working for others.
    const who = this.s.network(ip) || 'unknown';
    try {
      await this.s.openModel.create({ organizationId: link.organizationId, linkId: link._id, day: `decline:${now.toISOString().slice(0, 10)}`, who, at: now });
      await this.s.linkModel
        .updateOne({ _id: link._id }, { $inc: { declines: 1 }, ...(reason ? { $push: { declineReasons: { $each: [{ at: now, reason }], $slice: -100 } } } : {}) })
        .exec();
    } catch (e: any) {
      if (e?.code !== 11000) throw e;
    }
    return { declined: true };
  }

  /* ======================================================= returning visitor */

  /** Email a one-time code when this email belongs to a visitor of the organization. Same answer either way. */
  async verifyStart(token: string, body: Lean) {
    const { org } = await this.load(token);
    const email = str(body?.email, 254).toLowerCase();
    if (!EMAIL_RE.test(email)) throw new BadRequestException('Enter a valid email address.');
    const Visitor = this.s.model('Visitor');
    const known = Visitor ? await Visitor.exists({ organizationId: org._id, email }) : null;
    const emailHash = sha(`${String(org._id)}|${email}`);
    if (known && this.mailer) {
      const recent = await this.otpModel.countDocuments({ organizationId: org._id, emailHash, createdAt: { $gte: new Date(Date.now() - 10 * 60_000) } });
      if (recent < 3) {
        const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
        await this.otpModel.create({ organizationId: org._id, emailHash, codeHash: sha(`${emailHash}|${code}`), expiresAt: new Date(Date.now() + 10 * 60_000) });
        await this.mailer.send({
          to: email,
          subject: `Your ${org.name} code: ${code}`,
          text: `Your code is ${code}. It expires in 10 minutes. If you didn't ask for it, ignore this email.`,
          html: `<p>Your code is <strong>${code}</strong>. It expires in 10 minutes.</p><p>If you didn't ask for it, ignore this email.</p>`,
        });
      }
    }
    return { sent: true, message: 'If we know this email address, we sent it a 6-digit code.' };
  }

  async verifyConfirm(token: string, body: Lean) {
    const { org } = await this.load(token);
    const email = str(body?.email, 254).toLowerCase();
    const code = str(body?.code, 10).replace(/\D/g, '');
    const emailHash = sha(`${String(org._id)}|${email}`);
    const otp = (await this.otpModel.findOne({ organizationId: org._id, emailHash, usedAt: null, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).lean().exec()) as Lean | null;
    if (!otp || otp.attempts >= 5) throw new BadRequestException('This code is not valid. Ask for a new one.');
    if (sha(`${emailHash}|${code}`) !== otp.codeHash) {
      await this.otpModel.updateOne({ _id: otp._id }, { $inc: { attempts: 1 } }).exec();
      throw new BadRequestException('This code is not valid.');
    }
    await this.otpModel.updateOne({ _id: otp._id }, { $set: { usedAt: new Date() } }).exec();
    const Visitor = this.s.model('Visitor');
    const v = Visitor ? ((await Visitor.findOne({ organizationId: org._id, email }).select('firstName lastName phone').lean().exec()) as Lean | null) : null;
    if (!v) throw new NotFoundException('No details to reuse.');
    return { firstName: v.firstName ?? '', lastName: v.lastName ?? '', email, phone: v.phone ?? '', verified: signVerified(String(org._id), email) };
  }
}
