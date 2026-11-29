/**
 * connect-templates.ts — Fockis Connect visitor forms.
 *
 * One form engine, one template per organization category. The universal
 * fields (name, contact, visit date, location, first visit, message, consent)
 * are shared; each category adds its own questions. Nothing here is specific
 * to churches except the faith template itself.
 *
 * Field modes (required / optional / hidden) can be overridden per
 * organization (settings.fieldModes); the core identity field can't be hidden.
 */

export type ConnectCategory =
  | 'faith'
  | 'education'
  | 'civic'
  | 'social'
  | 'nonprofit'
  | 'business'
  | 'sports'
  | 'arts'
  | 'health'
  | 'youth'
  | 'clubs'
  | 'technology'
  | 'environment'
  | 'other';

export type ConnectFieldType =
  | 'heading'
  | 'info'
  | 'text'
  | 'textarea'
  | 'email'
  | 'phone'
  | 'number'
  | 'date'
  | 'time'
  | 'select'
  | 'radio'
  | 'checkboxes'
  | 'country'
  | 'branch'
  | 'service'
  | 'consent';

export type FieldMode = 'required' | 'optional' | 'hidden';

export interface ConnectOption {
  value: string;
  label: string;
}

export interface ConnectField {
  id: string;
  type: ConnectFieldType;
  label: string;
  help?: string;
  mode: FieldMode;
  options?: ConnectOption[];
  /** Show only when another field has this value (radio/select) or includes it (checkboxes). */
  showIf?: { field: string; value: string };
  /** Kept apart and shown only to staff allowed to see private member information. */
  sensitive?: boolean;
  max?: number;
  min?: number;
  placeholder?: string;
}

export interface ConnectTemplate {
  category: ConnectCategory;
  title: string;
  welcome: string;
  buttonLabel: string;
  submitLabel: string;
  confirmation: string;
  /** Wording for the membership action ("Become a Member", "Join Our Club"…). */
  membershipLabel: string;
  fields: ConnectField[];
}

/* ---------------------------------------------------------------- category */

const TYPE_CATEGORY: Record<string, ConnectCategory> = {
  church: 'faith',
  christian_church: 'faith',
  christian_ministry: 'faith',
  christian_fellowship: 'faith',
  mission: 'faith',
  prayer_organization: 'faith',
  christian_network: 'faith',
  christian_nonprofit: 'faith',
  bible_study_organization: 'faith',
  mosque: 'faith',
  islamic_organization: 'faith',
  synagogue: 'faith',
  jewish_organization: 'faith',
  temple: 'faith',
  religious_organization: 'faith',
  religious_institution: 'faith',
  faith_organization: 'faith',
  school: 'education',
  elementary_school: 'education',
  middle_school: 'education',
  high_school: 'education',
  private_school: 'education',
  public_school: 'education',
  charter_school: 'education',
  college: 'education',
  university: 'education',
  community_college: 'education',
  vocational_school: 'education',
  technical_school: 'education',
  trade_school: 'education',
  academy: 'education',
  training_institute: 'education',
  training_organization: 'education',
  educational_organization: 'education',
  educational_institution: 'education',
  student_organization: 'education',
  education_organization: 'education',
  institute: 'education',
  government: 'civic',
  government_organization: 'civic',
  civic_organization: 'civic',
  civic_group: 'civic',
  political_organization: 'civic',
  political_party: 'civic',
  advocacy_organization: 'civic',
  public_service: 'civic',
  public_affairs_organization: 'civic',
  public_affairs: 'civic',
  community_action_organization: 'civic',
  community: 'social',
  community_organization: 'social',
  social_organization: 'social',
  neighborhood: 'social',
  community_group: 'social',
  support_group: 'social',
  nonprofit: 'nonprofit',
  non_profit: 'nonprofit',
  nonprofit_organization: 'nonprofit',
  charity: 'nonprofit',
  foundation: 'nonprofit',
  humanitarian: 'nonprofit',
  humanitarian_organization: 'nonprofit',
  relief_organization: 'nonprofit',
  volunteer_organization: 'nonprofit',
  business: 'business',
  company: 'business',
  corporation: 'business',
  startup: 'business',
  startup_organization: 'business',
  professional_organization: 'business',
  professional_association: 'business',
  trade_association: 'business',
  industry_association: 'business',
  business_association: 'business',
  commerce: 'business',
  cooperative: 'business',
  sports: 'sports',
  sport: 'sports',
  athletic: 'sports',
  athletics: 'sports',
  recreation: 'sports',
  sports_club: 'sports',
  sports_organization: 'sports',
  sports_team: 'sports',
  sports_league: 'sports',
  athletic_team: 'sports',
  athletic_organization: 'sports',
  recreation_organization: 'sports',
  fitness_organization: 'sports',
  arts: 'arts',
  art: 'arts',
  culture: 'arts',
  cultural_organization: 'arts',
  museum: 'arts',
  gallery: 'arts',
  theater: 'arts',
  theatre: 'arts',
  dance: 'arts',
  music: 'arts',
  music_organization: 'arts',
  creative_organization: 'arts',
  arts_organization: 'arts',
  theater_organization: 'arts',
  performing_arts_organization: 'arts',
  health: 'health',
  healthcare: 'health',
  medical: 'health',
  wellness: 'health',
  clinic: 'health',
  health_organization: 'health',
  healthcare_organization: 'health',
  medical_organization: 'health',
  wellness_organization: 'health',
  mental_health_organization: 'health',
  youth: 'youth',
  youth_organization: 'youth',
  family: 'youth',
  family_organization: 'youth',
  parent_organization: 'youth',
  children_organization: 'youth',
  childrens_organization: 'youth',
  club: 'clubs',
  association: 'clubs',
  society: 'clubs',
  alumni: 'clubs',
  alumni_organization: 'clubs',
  alumni_association: 'clubs',
  hobby: 'clubs',
  interest_group: 'clubs',
  technology: 'technology',
  tech: 'technology',
  developer: 'technology',
  developer_organization: 'technology',
  innovation: 'technology',
  innovation_organization: 'technology',
  software: 'technology',
  software_organization: 'technology',
  technology_organization: 'technology',
  technology_group: 'technology',
  environment: 'environment',
  environmental: 'environment',
  environmental_organization: 'environment',
  conservation: 'environment',
  conservation_organization: 'environment',
  sustainability: 'environment',
  climate: 'environment',
  climate_organization: 'environment',
  other: 'other',
};

export function categoryOf(type: string | null | undefined): ConnectCategory {
  const t = String(type ?? '').trim().toLowerCase();
  if (TYPE_CATEGORY[t]) return TYPE_CATEGORY[t];
  const label = t.replace(/_/g, ' ');
  if (/church|christian|ministry|fellowship|mission|prayer|bible|religious|faith|mosque|islamic|synagogue|jewish|temple/.test(label)) return 'faith';
  if (/school|college|university|academy|education|student|training|institute|vocational|technical/.test(label)) return 'education';
  if (/political|civic|government|advocacy|public affairs/.test(label)) return 'civic';
  if (/nonprofit|charity|foundation|humanitarian|relief|volunteer/.test(label)) return 'nonprofit';
  if (/business|company|startup|professional|trade association|industry/.test(label)) return 'business';
  if (/sport|athletic|recreation|team|league|fitness/.test(label)) return 'sports';
  if (/art|culture|cultural|music|theater|theatre|dance|creative/.test(label)) return 'arts';
  if (/health|medical|wellness|clinic|mental health/.test(label)) return 'health';
  if (/youth|family|parent|children/.test(label)) return 'youth';
  if (/club|association|society|alumni/.test(label)) return 'clubs';
  if (/technology|tech|developer|innovation|software/.test(label)) return 'technology';
  if (/environment|conservation|sustainability|climate/.test(label)) return 'environment';
  if (/community|social|neighborhood|support/.test(label)) return 'social';
  return 'other';
}

const CHURCH_TYPES = new Set(['church', 'christian_church', 'christian_ministry', 'christian_fellowship', 'christian_network', 'christian_nonprofit', 'bible_study_organization', 'mission', 'prayer_organization']);

/* ------------------------------------------------------------------ fields */

const o = (pairs: [string, string][]): ConnectOption[] => pairs.map(([value, label]) => ({ value, label }));
const YES_NO = o([['yes', 'Yes'], ['no', 'No']]);

/** Fields every organization gets (in this order around the category questions). */
function universalStart(locationLabel: string): ConnectField[] {
  return [
    { id: 'firstName', type: 'text', label: 'First name', mode: 'required', max: 80 },
    { id: 'lastName', type: 'text', label: 'Last name', mode: 'required', max: 80 },
    { id: 'email', type: 'email', label: 'Email address', mode: 'optional', max: 160 },
    { id: 'phone', type: 'phone', label: 'Phone number', mode: 'optional', max: 40, help: 'Include your country code.' },
    {
      id: 'preferredContact',
      type: 'radio',
      label: 'Best way to reach you',
      mode: 'hidden',
      options: o([['email', 'Email'], ['phone', 'Phone call'], ['text', 'Text message'], ['whatsapp', 'WhatsApp']]),
    },
    { id: 'country', type: 'country', label: 'Country', mode: 'hidden' },
    { id: 'city', type: 'text', label: 'City', mode: 'hidden', max: 80 },
    { id: 'visitDate', type: 'date', label: 'Date of your visit', mode: 'required' },
    { id: 'branchId', type: 'branch', label: locationLabel, mode: 'optional' },
    {
      id: 'firstTime',
      type: 'radio',
      label: 'Is this your first visit?',
      mode: 'required',
      options: o([['yes', 'Yes, this is my first visit'], ['no', 'No, I have visited before']]),
    },
  ];
}

function universalEnd(): ConnectField[] {
  return [
    { id: 'message', type: 'textarea', label: 'Additional message', mode: 'optional', max: 1000, placeholder: 'How can we help you?' },
    { id: 'guests', type: 'number', label: 'People visiting with you', mode: 'hidden', min: 0, max: 30, help: 'Not counting yourself.' },
    {
      id: 'inviteCode',
      type: 'text',
      label: 'Were you invited by someone?',
      help: 'Optional: enter the invitation code they gave you. It only tells the organization who invited you.',
      mode: 'optional',
      max: 12,
      placeholder: 'Invitation code',
    },
    { id: 'contactConsent', type: 'consent', label: 'I agree to be contacted about my visit.', mode: 'optional' },
  ];
}

/* --------------------------------------------------------------- templates */

function faith(type: string, name: string): Omit<ConnectTemplate, 'fields'> & { extra: ConnectField[] } {
  const church = CHURCH_TYPES.has(type);
  const place = church ? 'church' : 'community';
  return {
    category: 'faith',
    title: church ? 'Church Connect Card' : 'Connect Card',
    welcome: 'We are glad you are here. We would love to get to know you.',
    buttonLabel: "I'm Visiting",
    submitLabel: 'Submit Visitor Card',
    confirmation: church
      ? 'Thank you for visiting our church! We are delighted that you joined us today.'
      : `Thank you for visiting ${name}! We are delighted that you joined us today.`,
    membershipLabel: 'Become a Member',
    extra: [
      { id: 'service', type: 'service', label: church ? 'Which worship service did you attend?' : 'Which service or gathering did you attend?', mode: 'optional' },
      {
        id: 'heardAbout',
        type: 'select',
        label: church ? 'How did you hear about our church?' : 'How did you hear about us?',
        mode: 'optional',
        options: o([['friend', 'A friend or family member'], ['social', 'Social media'], ['website', 'Website or Fockis'], ['passing', 'I was passing by'], ['event', 'An event'], ['other', 'Other']]),
      },
      {
        id: 'interests',
        type: 'checkboxes',
        label: 'I would like to…',
        mode: 'optional',
        options: o([
          ['learn_more', `Learn more about the ${place}`],
          ['membership', 'Become a member'],
          ['ministry', church ? 'Join a ministry' : 'Get involved'],
          ['speak_leader', church ? 'Speak with a pastor' : 'Speak with a leader'],
          ['prayer', 'Receive prayer'],
          ['events', 'Hear about upcoming events'],
        ]),
      },
      {
        id: 'prayerRequest',
        type: 'textarea',
        label: 'Prayer request (optional)',
        help: 'Only seen by the people who care for prayer requests.',
        mode: 'optional',
        sensitive: true,
        max: 1000,
        showIf: { field: 'interests', value: 'prayer' },
      },
      {
        id: 'membershipInfo',
        type: 'info',
        label: 'Becoming a member',
        help: 'Ticking this box does not apply for membership. After sending your card you can open the membership request form.',
        mode: 'optional',
        showIf: { field: 'interests', value: 'membership' },
      },
      { id: 'withFamily', type: 'radio', label: 'Are you visiting with family?', mode: 'optional', options: YES_NO },
      { id: 'familyCount', type: 'number', label: 'How many family members are with you?', mode: 'optional', min: 1, max: 30, showIf: { field: 'withFamily', value: 'yes' } },
    ],
  };
}

const PURPOSE = (pairs: [string, string][]): ConnectField => ({ id: 'purpose', type: 'select', label: 'Purpose of your visit', mode: 'optional', options: o(pairs) });

function template(category: ConnectCategory, type: string, name: string): ConnectTemplate {
  let t: Omit<ConnectTemplate, 'fields'> & { extra: ConnectField[]; location?: string };
  const membershipLabel: Record<ConnectCategory, string> = {
    faith: 'Become a Member',
    education: 'Apply to Join',
    civic: 'Become a Member',
    social: 'Join Our Community',
    nonprofit: 'Join Our Community',
    business: 'Apply for Membership',
    sports: 'Join Our Club',
    arts: 'Become a Member',
    health: 'Become a Member',
    youth: 'Join Our Community',
    clubs: 'Join Our Club',
    technology: 'Join Our Community',
    environment: 'Join Our Community',
    other: 'Become a Member',
  };
  const generic = (title: string, button: string, extra: ConnectField[], welcome = `Welcome to ${name}. Please tell us a little about your visit.`) => ({
    category,
    title,
    welcome,
    buttonLabel: button,
    submitLabel: 'Submit Registration',
    confirmation: `Thank you for visiting ${name}. Your registration was received.`,
    membershipLabel: membershipLabel[category],
    extra,
  });

  switch (category) {
    case 'faith':
      t = faith(type, name);
      break;
    case 'education':
      t = {
        ...generic('Campus Visitor Registration', 'Register Your Campus Visit', [
          { id: 'department', type: 'text', label: 'Department or office you are visiting', mode: 'optional', max: 120 },
          { id: 'program', type: 'text', label: 'Program of interest', mode: 'optional', max: 120 },
          PURPOSE([['tour', 'Campus tour'], ['admissions', 'Admissions information'], ['enrollment', 'Enrollment information'], ['advising', 'Academic advising'], ['event', 'An event'], ['meeting', 'A meeting'], ['other', 'Other']]),
          {
            id: 'interests',
            type: 'checkboxes',
            label: 'I would like…',
            mode: 'optional',
            options: o([['tour', 'A campus tour'], ['admissions', 'Admissions information'], ['enrollment', 'Enrollment information'], ['advising', 'Academic advising']]),
          },
        ]),
        location: 'Campus',
      };
      break;
    case 'business':
      t = generic('Business Visitor Registration', 'Register Your Visit', [
        { id: 'company', type: 'text', label: 'Company name', mode: 'optional', max: 120 },
        { id: 'jobTitle', type: 'text', label: 'Job title', mode: 'optional', max: 120 },
        { id: 'visiting', type: 'text', label: 'Person or department you are visiting', mode: 'optional', max: 120 },
        PURPOSE([['meeting', 'Meeting'], ['interview', 'Interview'], ['partnership', 'Business partnership'], ['sales', 'Sales or vendor visit'], ['delivery', 'Delivery'], ['other', 'Other']]),
        { id: 'appointmentRef', type: 'text', label: 'Appointment reference (if you have one)', mode: 'optional', max: 60 },
      ]);
      break;
    case 'nonprofit':
    case 'social':
    case 'environment':
      t = generic(
        'Community Connect',
        'Connect With Us',
        [
          {
            id: 'interests',
            type: 'checkboxes',
            label: 'I am interested in…',
            mode: 'optional',
            options: o([['programs', 'Your programs'], ['volunteer', 'Volunteer opportunities'], ['assistance', 'Community assistance'], ['partnership', 'Partnership opportunities'], ['donation', 'Donation information']]),
          },
          PURPOSE([['program', 'A program or activity'], ['volunteer', 'Volunteering'], ['assistance', 'Getting assistance'], ['meeting', 'A meeting'], ['event', 'An event'], ['other', 'Other']]),
        ],
        `Welcome to ${name}. We would love to stay connected.`,
      );
      break;
    case 'sports':
      t = generic('Guest Registration', 'Guest Registration', [
        { id: 'sport', type: 'text', label: 'Sport or activity', mode: 'optional', max: 80 },
        { id: 'team', type: 'text', label: 'Team of interest', mode: 'optional', max: 80 },
        {
          id: 'interests',
          type: 'checkboxes',
          label: 'I am interested in…',
          mode: 'optional',
          options: o([['training', 'A training program'], ['facility', 'Visiting the facilities'], ['membership', 'Club membership']]),
        },
      ]);
      break;
    case 'arts':
      t = generic('Cultural Visitor Registration', 'Register Your Visit', [
        { id: 'exhibition', type: 'text', label: 'Exhibition or event', mode: 'optional', max: 120 },
        {
          id: 'interests',
          type: 'checkboxes',
          label: 'I am interested in…',
          mode: 'optional',
          options: o([['programs', 'Cultural programs'], ['workshops', 'Workshops'], ['membership', 'Membership']]),
        },
      ]);
      break;
    case 'health':
      t = generic('Visitor Registration', 'Visitor Registration', [
        PURPOSE([['appointment', 'An appointment'], ['program', 'A program or class'], ['information', 'Information'], ['visiting', 'Visiting someone'], ['other', 'Other']]),
        { id: 'healthNotice', type: 'info', label: 'Privacy', help: 'Please do not include medical information in this form.', mode: 'optional' },
      ]);
      break;
    case 'youth':
      t = generic('Family Connect', 'Family Connect', [
        {
          id: 'interests',
          type: 'checkboxes',
          label: 'We are interested in…',
          mode: 'optional',
          options: o([['programs', 'Youth and family programs'], ['events', 'Family events'], ['volunteer', 'Volunteering'], ['membership', 'Joining']]),
        },
        { id: 'withFamily', type: 'radio', label: 'Are you visiting with family?', mode: 'optional', options: YES_NO },
        { id: 'familyCount', type: 'number', label: 'How many family members are with you?', mode: 'optional', min: 1, max: 30, showIf: { field: 'withFamily', value: 'yes' } },
      ]);
      break;
    case 'clubs':
      t = generic('Guest Registration', 'Register as a Guest', [
        { id: 'invitedBy', type: 'text', label: 'Invited by (optional)', mode: 'optional', max: 120 },
        { id: 'interests', type: 'checkboxes', label: 'I am interested in…', mode: 'optional', options: o([['activities', 'Club activities'], ['events', 'Events'], ['membership', 'Membership']]) },
      ]);
      break;
    case 'civic':
    case 'technology':
      t = generic('Visitor Registration', 'Register Your Visit', [
        PURPOSE([['meeting', 'A meeting'], ['event', 'An event'], ['information', 'Information'], ['volunteer', 'Volunteering'], ['other', 'Other']]),
        { id: 'interests', type: 'checkboxes', label: 'I am interested in…', mode: 'optional', options: o([['events', 'Events'], ['programs', 'Programs'], ['membership', 'Membership']]) },
      ]);
      break;
    default:
      t = generic('Visitor Registration', 'Visitor Registration', [
        PURPOSE([['meeting', 'A meeting'], ['event', 'An event'], ['information', 'Information'], ['other', 'Other']]),
      ]);
  }

  const location = t.location ?? 'Location';
  const { extra, location: _l, ...rest } = t as typeof t & { location?: string };
  void _l;
  return { ...rest, fields: [...universalStart(location), ...extra, ...universalEnd()] };
}

/** Identity fields that can never be hidden. */
export const LOCKED_FIELDS = new Set(['firstName', 'visitDate']);

/**
 * The organization's form: its category template with the organization's
 * field modes applied (unknown ids ignored, locked fields stay required).
 */
export function buildTemplate(type: string, name: string, fieldModes: Record<string, string> = {}): ConnectTemplate {
  const base = template(categoryOf(type), String(type ?? '').toLowerCase(), name);
  return {
    ...base,
    fields: base.fields.map((f) => {
      const wanted = fieldModes[f.id];
      if (LOCKED_FIELDS.has(f.id)) return { ...f, mode: 'required' as FieldMode };
      if (wanted === 'required' || wanted === 'optional' || wanted === 'hidden') {
        // Info blocks are never "required".
        if (f.type === 'info' && wanted === 'required') return f;
        return { ...f, mode: wanted };
      }
      return f;
    }),
  };
}

/** Is a conditional field showing, given the answers? */
export function isShown(field: ConnectField, answers: Record<string, unknown>): boolean {
  if (field.mode === 'hidden') return false;
  if (!field.showIf) return true;
  const v = answers[field.showIf.field];
  return Array.isArray(v) ? v.map(String).includes(field.showIf.value) : String(v ?? '') === field.showIf.value;
}
