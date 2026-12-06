/**
 * group-types.ts
 * -----------------------------------------------------------------------------
 * Group types ("Bible Study", "Volunteer Team", "Research Group"…) depend on the
 * kind of organization. Every organization starts with the preset list for its
 * kind; administrators can rename or deactivate presets and add their own
 * types. Changes are stored on the existing group policy document
 * (church_group_policies.groupTypes) — no new collection.
 *
 * ChurchGroup.typeKey holds the chosen type. The older `category` field is kept
 * in step (bible_study, prayer, fellowship…) so existing screens, filters and
 * reports keep working.
 * -----------------------------------------------------------------------------
 */

export type OrgKind = 'church' | 'faith' | 'government' | 'nonprofit' | 'education' | 'other';

export interface GroupTypeDef {
  key: string;
  label: string;
  description: string;
  active: boolean;
  /** true = added by the organization (not a preset). */
  custom: boolean;
}

/** Stored overrides / additions (policy.groupTypes). */
export interface StoredGroupType {
  key: string;
  label?: string;
  description?: string;
  active?: boolean;
  custom?: boolean;
}

type Preset = [key: string, label: string, description: string];

const PRESETS: Record<OrgKind, Preset[]> = {
  church: [
    ['bible_study', 'Bible Study', 'Study scripture together.'],
    ['prayer_group', 'Prayer Group', 'Pray for one another and the community.'],
    ['youth_group', 'Youth Group', 'Teens and young adults.'],
    ['choir', 'Choir', 'Worship music and rehearsals.'],
    ['ministry', 'Ministry', 'Serve in a ministry area.'],
    ['small_group', 'Small Group', 'Fellowship in a smaller circle.'],
  ],
  faith: [
    ['study_group', 'Study Group', 'Learn and study together.'],
    ['prayer_group', 'Prayer Group', 'Pray for one another and the community.'],
    ['youth_group', 'Youth Group', 'Teens and young adults.'],
    ['choir', 'Choir & Music', 'Music and rehearsals.'],
    ['small_group', 'Small Group', 'Fellowship in a smaller circle.'],
    ['volunteer_team', 'Volunteer Team', 'Serve the community.'],
  ],
  government: [
    ['administrative_team', 'Administrative Team', 'Internal administration and coordination.'],
    ['social_services', 'Social Services', 'Social support programs.'],
    ['child_protection', 'Child Protection', 'Protection and welfare of children.'],
    ['regional_coordination', 'Regional Coordination', 'Coordinate offices and regions.'],
    ['community_outreach', 'Community Outreach', 'Work with communities and partners.'],
    ['volunteer_team', 'Volunteer Team', 'Volunteers and helpers.'],
    ['project_committee', 'Project Committee', 'Plan and follow a project.'],
    ['training_group', 'Training Group', 'Training and capacity building.'],
  ],
  nonprofit: [
    ['administrative_team', 'Administrative Team', 'Internal administration and coordination.'],
    ['social_services', 'Social Services', 'Social support programs.'],
    ['child_protection', 'Child Protection', 'Protection and welfare of children.'],
    ['regional_coordination', 'Regional Coordination', 'Coordinate offices and regions.'],
    ['community_outreach', 'Community Outreach', 'Work with communities and partners.'],
    ['volunteer_team', 'Volunteer Team', 'Volunteers and helpers.'],
    ['project_committee', 'Project Committee', 'Plan and follow a project.'],
    ['training_group', 'Training Group', 'Training and capacity building.'],
  ],
  education: [
    ['study_group', 'Study Group', 'Learn together.'],
    ['faculty_team', 'Faculty Team', 'Teachers and staff.'],
    ['student_association', 'Student Association', 'Student-led association.'],
    ['research_group', 'Research Group', 'Research projects.'],
    ['training_group', 'Training Group', 'Training and workshops.'],
  ],
  other: [
    ['team', 'Team', 'People working together.'],
    ['committee', 'Committee', 'Decide and follow up on a topic.'],
    ['working_group', 'Working Group', 'Work on a specific subject.'],
    ['project_team', 'Project Team', 'Plan and deliver a project.'],
    ['volunteer_team', 'Volunteer Team', 'Volunteers and helpers.'],
    ['training_group', 'Training Group', 'Training and workshops.'],
    ['interest_group', 'Interest Group', 'People who share an interest.'],
  ],
};

const CHURCHY = /church|christian|ministry|fellowship|mission|bible|prayer|evangel|baptist|methodist|pentecost|catholic|parish|congregation|chapel|cathedral|diocese/;
const FAITH = /mosque|synagogue|temple|faith|religio|islam|jewish|hindu|buddh|sikh|spiritual|interfaith|worship/;
const GOV = /government|public_service|public_affairs|ministry_of|municipal|agency|institution|civic|political|advocacy|community_action/;
const NONPROFIT = /nonprofit|non_profit|charity|charitable|foundation|ngo|relief|humanitarian|volunteer|philanthrop/;
const EDU = /school|college|university|academy|institute|education|training_organization|student/;

/** Kind of organization, from its stored organizationType. */
export function orgKindOf(type?: string | null): OrgKind {
  const t = String(type ?? '').toLowerCase();
  if (!t) return 'other';
  if (CHURCHY.test(t)) return 'church';
  if (FAITH.test(t)) return 'faith';
  if (EDU.test(t)) return 'education';
  if (GOV.test(t)) return 'government';
  if (NONPROFIT.test(t)) return 'nonprofit';
  return 'other';
}

export const cleanKey = (v: unknown) =>
  String(v ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Presets for the kind, with the organization's changes and additions. */
export function effectiveGroupTypes(kind: OrgKind, stored: StoredGroupType[] | null | undefined): GroupTypeDef[] {
  const saved = new Map((stored ?? []).filter((s) => s && s.key).map((s) => [String(s.key), s]));
  const out: GroupTypeDef[] = PRESETS[kind].map(([key, label, description]) => {
    const s = saved.get(key);
    return {
      key,
      label: clip(s?.label, 60) || label,
      description: s?.description !== undefined ? clip(s.description, 200) : description,
      active: s?.active !== false,
      custom: false,
    };
  });
  const presetKeys = new Set(out.map((t) => t.key));
  for (const s of stored ?? []) {
    if (!s?.key || presetKeys.has(s.key) || !s.custom) continue;
    const label = clip(s.label, 60);
    if (!label) continue;
    out.push({ key: s.key, label, description: clip(s.description, 200), active: s.active !== false, custom: true });
  }
  return out;
}

/** The older category kept in step with the type (existing filters and reports). */
export function legacyCategoryFor(typeKey: string): string {
  if (/bible|study/.test(typeKey)) return 'bible_study';
  if (/prayer/.test(typeKey)) return 'prayer';
  if (/youth|student|age/.test(typeKey)) return 'age';
  if (/family|marriage/.test(typeKey)) return 'family';
  if (/outreach|social_services|volunteer|child_protection|mission/.test(typeKey)) return 'outreach';
  if (/small_group|fellowship|interest/.test(typeKey)) return 'fellowship';
  return 'custom';
}

/** Type of a group saved before types existed (from its category / groupType). */
export function typeKeyOfGroup(g: { typeKey?: string | null; category?: string | null; groupType?: string | null }): string {
  if (g.typeKey) return String(g.typeKey);
  const c = String(g.category ?? '');
  const t = String(g.groupType ?? '');
  if (c === 'bible_study' || t === 'bible_study') return 'bible_study';
  if (c === 'prayer' || t === 'prayer_group') return 'prayer_group';
  if (c === 'fellowship' || t === 'small_group') return 'small_group';
  return '';
}

export const MAX_CUSTOM_TYPES = 40;
