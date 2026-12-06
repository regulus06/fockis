/**
 * org-categories.ts — the 13 Fockis Organizations categories (server side).
 *
 * Same identifiers and the same type → category mapping as the web app
 * (web/src/features/organizations/ui/orgTerminology.ts + orgCategories.ts),
 * with Education folded into Other, as on the Discover page.
 * Used by the public homepage, category discovery and news distribution.
 */

export const ORG_CATEGORIES = [
  'faith',
  'business',
  'nonprofit',
  'sports',
  'social',
  'civic',
  'clubs',
  'arts',
  'health',
  'youth',
  'technology',
  'environment',
  'other',
] as const;

export type OrgCategory = (typeof ORG_CATEGORIES)[number];

export const ORG_CATEGORY_LABEL: Record<OrgCategory, string> = {
  faith: 'Faith & Religion',
  business: 'Business & Professional',
  nonprofit: 'Nonprofit & Charity',
  sports: 'Sports & Recreation',
  social: 'Community & Social',
  civic: 'Civic & Political',
  clubs: 'Clubs & Associations',
  arts: 'Arts & Culture',
  health: 'Health & Wellness',
  youth: 'Youth & Family',
  technology: 'Technology',
  environment: 'Environment',
  other: 'Other',
};

export const isOrgCategory = (v: unknown): v is OrgCategory => typeof v === 'string' && (ORG_CATEGORIES as readonly string[]).includes(v);

const TYPE_CATEGORY: Record<string, OrgCategory> = {
  church: 'faith', christian_church: 'faith', christian_ministry: 'faith', christian_fellowship: 'faith', mission: 'faith',
  prayer_organization: 'faith', christian_network: 'faith', christian_nonprofit: 'faith', bible_study_organization: 'faith',
  mosque: 'faith', islamic_organization: 'faith', synagogue: 'faith', jewish_organization: 'faith', temple: 'faith',
  religious_organization: 'faith', religious_institution: 'faith', faith_organization: 'faith',
  government_organization: 'civic', civic_organization: 'civic', political_organization: 'civic', political_party: 'civic',
  advocacy_organization: 'civic', public_affairs_organization: 'civic', community_action_organization: 'civic',
  community_organization: 'social', social_organization: 'social', community_group: 'social', neighborhood_organization: 'social', support_group: 'social',
  nonprofit: 'nonprofit', nonprofit_organization: 'nonprofit', charity: 'nonprofit', foundation: 'nonprofit',
  humanitarian_organization: 'nonprofit', relief_organization: 'nonprofit', volunteer_organization: 'nonprofit',
  business: 'business', company: 'business', startup_organization: 'business', professional_organization: 'business',
  professional_association: 'business', trade_association: 'business', industry_association: 'business', business_association: 'business',
  sports_club: 'sports', sports_organization: 'sports', sports_league: 'sports', athletic_team: 'sports',
  athletic_organization: 'sports', recreation_organization: 'sports', fitness_organization: 'sports',
  arts_organization: 'arts', cultural_organization: 'arts', music_organization: 'arts', theater_organization: 'arts',
  theatre_organization: 'arts', dance_organization: 'arts', creative_organization: 'arts', performing_arts_organization: 'arts',
  health_organization: 'health', healthcare_organization: 'health', medical_organization: 'health', wellness_organization: 'health', mental_health_organization: 'health',
  youth_organization: 'youth', family_organization: 'youth', parent_organization: 'youth', children_organization: 'youth', childrens_organization: 'youth',
  club: 'clubs', association: 'clubs', society: 'clubs', alumni_organization: 'clubs', alumni_association: 'clubs',
  technology_organization: 'technology', technology_group: 'technology', developer_organization: 'technology',
  software_organization: 'technology', innovation_organization: 'technology',
  environmental_organization: 'environment', environment_organization: 'environment', conservation_organization: 'environment', climate_organization: 'environment',
  other: 'other',
};

/** Category of a stored organization type (unknown and education types → "other"). */
export function categoryOfType(type?: string | null): OrgCategory {
  return TYPE_CATEGORY[String(type ?? '').trim().toLowerCase()] ?? 'other';
}

/** Every stored organization type that belongs to a category. */
export function typesOfCategory(category: OrgCategory, allTypes: readonly string[]): string[] {
  return allTypes.filter((t) => categoryOfType(t) === category);
}

/** Organizations distribution from a form: categories limited to the 13 Fockis Organizations categories. */
export function cleanOrganizationsDistribution(d: Record<string, unknown>, canFeature: boolean) {
  const cats = Array.isArray(d.organizationCategories) ? d.organizationCategories : [];
  return {
    organizations: Boolean(d.organizations),
    organizationCategories: [...new Set(cats.map(String).filter(isOrgCategory))],
    allowFeatured: Boolean(d.allowFeatured) && canFeature,
  };
}
