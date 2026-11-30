/**
 * Service types and wording per organization category. Nothing here is church
 * specific unless the organization is a faith organization; every category
 * also accepts custom types.
 */

import { categoryOf, type ConnectCategory } from '../connect/connect-templates';

export interface ServiceTypeDef {
  key: string;
  label: string;
  icon: string;
}

const T = (key: string, label: string, icon: string): ServiceTypeDef => ({ key, label, icon });

const TYPES: Record<ConnectCategory, ServiceTypeDef[]> = {
  faith: [
    T('worship', 'Worship Service', 'church'),
    T('bible_study', 'Bible Study', 'book'),
    T('prayer', 'Prayer Meeting', 'hands'),
    T('youth', 'Youth Service', 'users'),
    T('choir', 'Choir Practice', 'music'),
    T('fellowship', 'Fellowship', 'coffee'),
    T('religious_education', 'Religious Education', 'cap'),
  ],
  education: [
    T('class', 'Regular Class', 'cap'),
    T('tutoring', 'Tutoring Session', 'book'),
    T('workshop', 'Academic Workshop', 'presentation'),
    T('campus_tour', 'Campus Tour', 'map'),
    T('admissions', 'Admissions Hours', 'clipboard'),
    T('student_support', 'Student Support', 'help'),
  ],
  business: [
    T('business_hours', 'Business Hours', 'briefcase'),
    T('consultation', 'Customer Consultation', 'chat'),
    T('appointment', 'Professional Appointment', 'calendar'),
    T('training', 'Training Session', 'presentation'),
    T('networking', 'Networking Session', 'handshake'),
  ],
  health: [
    T('consultation_hours', 'Consultation Hours', 'stethoscope'),
    T('wellness', 'Wellness Program', 'heart'),
    T('fitness', 'Fitness Class', 'dumbbell'),
    T('community_health', 'Community Health Session', 'users'),
  ],
  sports: [
    T('training', 'Training Session', 'dumbbell'),
    T('club_activity', 'Club Activity', 'trophy'),
    T('practice', 'Practice Session', 'timer'),
    T('recreation', 'Recreation Program', 'smile'),
  ],
  nonprofit: [
    T('food_distribution', 'Food Distribution', 'package'),
    T('assistance', 'Community Assistance', 'hands'),
    T('volunteer', 'Volunteer Session', 'heart'),
    T('outreach', 'Outreach Program', 'megaphone'),
  ],
  civic: [
    T('public_meeting', 'Public Meeting', 'users'),
    T('office_hours', 'Office Hours', 'briefcase'),
    T('community_session', 'Community Session', 'chat'),
  ],
  social: [T('gathering', 'Community Gathering', 'users'), T('activity', 'Activity', 'smile'), T('meeting', 'Meeting', 'chat')],
  arts: [T('rehearsal', 'Rehearsal', 'music'), T('workshop', 'Workshop', 'palette'), T('performance', 'Performance', 'star'), T('open_studio', 'Open Studio', 'palette')],
  youth: [T('youth_activity', 'Youth Activity', 'smile'), T('mentoring', 'Mentoring Session', 'users'), T('camp_day', 'Camp Day', 'tent')],
  clubs: [T('club_meeting', 'Club Meeting', 'users'), T('activity', 'Club Activity', 'trophy'), T('social', 'Social Evening', 'coffee')],
  technology: [T('meetup', 'Meetup', 'users'), T('workshop', 'Workshop', 'monitor'), T('office_hours', 'Office Hours', 'help')],
  environment: [T('cleanup', 'Clean-up Session', 'leaf'), T('volunteer', 'Volunteer Session', 'heart'), T('workshop', 'Workshop', 'presentation')],
  other: [T('session', 'Session', 'calendar'), T('meeting', 'Meeting', 'users'), T('activity', 'Activity', 'smile')],
};

export const SERVICE_ICONS = [
  'calendar', 'church', 'book', 'hands', 'users', 'music', 'coffee', 'cap', 'presentation', 'map', 'clipboard', 'help', 'briefcase', 'chat',
  'handshake', 'stethoscope', 'heart', 'dumbbell', 'trophy', 'timer', 'smile', 'package', 'megaphone', 'palette', 'star', 'tent', 'monitor', 'leaf', 'radio',
] as const;

export interface Wording {
  category: ConnectCategory;
  /** "Service" / "Class" / "Session"… */
  singular: string;
  plural: string;
  sectionTitle: string;
  hoursTitle: string;
}

const WORDS: Partial<Record<ConnectCategory, Omit<Wording, 'category'>>> = {
  faith: { singular: 'Service', plural: 'Services', sectionTitle: 'Our Service Schedule', hoursTitle: 'Office Hours' },
  education: { singular: 'Class', plural: 'Classes', sectionTitle: 'Class Schedule', hoursTitle: 'Our Opening Hours' },
  business: { singular: 'Session', plural: 'Sessions', sectionTitle: 'Our Opening Hours', hoursTitle: 'Business Hours' },
  health: { singular: 'Session', plural: 'Sessions', sectionTitle: 'Consultation Hours', hoursTitle: 'Our Opening Hours' },
  sports: { singular: 'Session', plural: 'Sessions', sectionTitle: 'Training Schedule', hoursTitle: 'Our Opening Hours' },
  nonprofit: { singular: 'Program', plural: 'Programs', sectionTitle: 'Programs & Activities', hoursTitle: 'Our Opening Hours' },
  youth: { singular: 'Activity', plural: 'Activities', sectionTitle: 'Programs & Activities', hoursTitle: 'Our Opening Hours' },
  arts: { singular: 'Session', plural: 'Sessions', sectionTitle: 'Upcoming Sessions', hoursTitle: 'Our Opening Hours' },
};

export function wordingFor(orgType: string | null | undefined): Wording {
  const category = categoryOf(orgType);
  const w = WORDS[category] ?? { singular: 'Activity', plural: 'Activities', sectionTitle: 'Our Weekly Schedule', hoursTitle: 'Our Opening Hours' };
  return { category, ...w };
}

export function typesFor(orgType: string | null | undefined): ServiceTypeDef[] {
  return TYPES[categoryOf(orgType)] ?? TYPES.other;
}

export const HOURS_KINDS = [
  { key: 'visiting', label: 'Public visiting hours' },
  { key: 'office', label: 'Office hours' },
  { key: 'reception', label: 'Reception hours' },
  { key: 'department', label: 'Department hours' },
  { key: 'appointment', label: 'Appointment hours' },
] as const;

export const EXCEPTION_TYPES = ['holiday', 'special_event', 'emergency', 'maintenance', 'weather', 'vacation', 'special_hours'] as const;
