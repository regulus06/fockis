/**
 * demoContent.ts — fictional sample content for the category websites.
 *
 * Used ONLY by the Showcase demonstrations and by the "preview" in the
 * creation wizard (clearly labelled as sample content). Never written to the
 * database and never shown on a real organization's website.
 *
 * Records have exactly the shape of real /category-items records, so the
 * demonstrations render through the same components as real organizations.
 */

import { CATEGORY_COLORS, categoryDef, defaultFeatures, initialsOf, type OrgItem } from "./categoryConfig";
import type { SiteData, SiteEvent, SiteNotice } from "./CategoryWebsite";

let n = 0;
const it = (kind: string, title: string, fields: Record<string, unknown> = {}): OrgItem => ({ id: `demo-${kind}-${++n}`, kind, title, fields, status: "published", visibility: "public", order: n });

const inDays = (d: number, h = 18, m = 0) => {
  const x = new Date();
  x.setDate(x.getDate() + d);
  x.setHours(h, m, 0, 0);
  return x.toISOString();
};
const ev = (id: string, title: string, d: number, h: number, location: string): SiteEvent => ({ id, title, startsAt: inDays(d, h), location });
const nt = (id: string, title: string, body: string, d: number): SiteNotice => ({ id, title, body, date: inDays(-d, 9) });

interface Sample {
  name: string;
  tagline: string;
  description: string;
  city: string;
  profile: Record<string, unknown>;
  items: OrgItem[];
  events: SiteEvent[];
  notices: SiteNotice[];
}

export const SAMPLES: Record<string, Sample> = {
  business: {
    name: "Summit Business Consulting",
    tagline: "Strategy that turns into results.",
    description: "We help growing companies make better decisions faster — with clear plans and hands-on support.",
    city: "Columbus, OH",
    profile: { industry: "Consulting", businessType: "LLC", opens: "08:30", closes: "17:30", appointments: "Weekdays" },
    items: [
      it("service", "Strategy", { summary: "Growth plans, market entry and board-ready roadmaps.", price: 1200, duration: "2 weeks" }),
      it("service", "Operations", { summary: "Process audits that cut cost and lead time." }),
      it("service", "People & Culture", { summary: "Hiring frameworks, training and leadership coaching." }),
      it("service", "Digital", { summary: "Tools, data and dashboards your team will actually use." }),
      it("product", "Growth Audit", { summary: "Two-week diagnostic with a 30-60-90 plan.", price: 2400 }),
      it("product", "Ops Sprint", { summary: "Four weeks to redesign one core process.", price: 6500 }),
      it("product", "Leadership Lab", { summary: "Six-session program for new managers.", price: 1800 }),
      it("portfolio", "Retail chain turnaround", { summary: "Margins up 6 points in 9 months.", client: "Sample client" }),
      it("portfolio", "Logistics redesign", { summary: "Delivery time cut by a third.", client: "Sample client" }),
      it("job", "Business Analyst", { location: "Columbus", employment: "Full time" }),
      it("job", "Operations Consultant", { location: "Remote", employment: "Full time" }),
    ],
    events: [ev("b1", "Growth planning workshop", 9, 9, "Summit offices")],
    notices: [nt("b2", "New office hours", "We are now open on Saturdays by appointment.", 3)],
  },
  nonprofit: {
    name: "Hope Bridge Foundation",
    tagline: "Clean water and schools for every village.",
    description: "We work with local leaders so every project is owned by the community it serves.",
    city: "Cap-Haïtien",
    profile: { nonprofitType: "Foundation", missionStatement: "Clean water and quality schools for every rural community, built and owned by local leaders.", beneficiaries: ["Children", "Families"], programs: ["Water", "Education", "Health"] },
    items: [
      it("campaign", "Clean Water 2026", { summary: "12 new wells for rural schools before the dry season.", goal: 50000, raised: 40200, endsOn: inDays(60).slice(0, 10) }),
      it("campaign", "School Kits", { summary: "Backpacks and books for 1,000 students.", goal: 15000, raised: 8600 }),
      it("campaign", "Clinic Fund", { summary: "A maternity wing for the district clinic.", goal: 60000, raised: 21300 }),
      it("project", "Village wells", { summary: "4 wells completed, 2 in progress.", status: "In progress", location: "North district" }),
      it("project", "Reading corners", { summary: "Libraries in 12 schools.", status: "Completed" }),
      it("opportunity", "Food drive", { summary: "Sort and pack food boxes.", schedule: "Saturdays 8:00 AM", spots: 12 }),
      it("opportunity", "Tutoring", { summary: "Help children with reading.", schedule: "Tuesdays 3:30 PM", spots: 6 }),
      it("partner", "Partner A"),
      it("partner", "Partner B"),
      it("partner", "Partner C"),
      it("impact", "Wells built", { value: "38" }),
      it("impact", "People with clean water", { value: "9,400" }),
      it("impact", "Students supported", { value: "2,100" }),
      it("impact", "Of gifts go to programs", { value: "94%" }),
    ],
    events: [ev("n1", "Annual gala", 18, 19, "Harbor Hall")],
    notices: [],
  },
  sports: {
    name: "Riverside United FC",
    tagline: "One club. One city. One team.",
    description: "Community football club with senior, youth and academy teams.",
    city: "Riverside",
    profile: { sport: "Football (soccer)", level: "Amateur league", headCoach: "M. Laurent", trainingGround: "Riverside Park", ageGroups: ["10–13", "14–17", "18+"] },
    items: [
      it("match", "Lakeside FC", { startsAt: inDays(2, 15), homeAway: "Home", venue: "Riverside Park", competition: "City League", status: "Scheduled" }),
      it("match", "Harbor City", { startsAt: inDays(-6, 15), homeAway: "Home", venue: "Riverside Park", competition: "City League", status: "Final", scoreFor: 3, scoreAgainst: 1 }),
      it("match", "North Stars", { startsAt: inDays(-13, 15), homeAway: "Away", competition: "City League", status: "Final", scoreFor: 1, scoreAgainst: 0 }),
      it("match", "Eastgate", { startsAt: inDays(-20, 15), homeAway: "Away", competition: "Cup", status: "Final", scoreFor: 0, scoreAgainst: 2 }),
      it("match", "Eastgate", { startsAt: inDays(16, 15), homeAway: "Home", competition: "City League", status: "Scheduled" }),
      it("standing", "Riverside United FC", { played: 14, won: 10, drawn: 2, lost: 2, points: 32 }),
      it("standing", "Lakeside FC", { played: 14, won: 9, drawn: 2, lost: 3, points: 29 }),
      it("standing", "Harbor City", { played: 14, won: 7, drawn: 4, lost: 3, points: 25 }),
      it("standing", "North Stars", { played: 14, won: 6, drawn: 3, lost: 5, points: 21 }),
      it("player", "K. Baptiste", { number: 1, position: "Goalkeeper", team: "Senior" }),
      it("player", "J. Morales", { number: 4, position: "Defender", team: "Senior" }),
      it("player", "D. Okafor", { number: 8, position: "Midfielder", team: "Senior" }),
      it("player", "L. Pierre", { number: 10, position: "Forward", team: "Senior" }),
      it("player", "S. Ruiz", { number: 7, position: "Forward", team: "Senior" }),
      it("player", "T. Adams", { number: 5, position: "Defender", team: "Senior" }),
      it("team", "Senior", { coach: "M. Laurent", ageGroup: "18+" }),
      it("team", "U16", { coach: "R. Diaz", ageGroup: "14–17" }),
      it("team", "U12", { coach: "A. Joseph", ageGroup: "10–13" }),
    ],
    events: [ev("s1", "Home match vs Lakeside FC — tickets", 2, 15, "Riverside Park")],
    notices: [],
  },
  social: {
    name: "Maple Grove Neighbors",
    tagline: "Neighbors helping neighbors.",
    description: "Our neighborhood association organizes cleanups, potlucks and a community garden.",
    city: "Maple Grove",
    profile: { communityType: "Neighborhood association", areaServed: "Maple Grove", meetingRhythm: "First Monday, 7:00 PM, public library", interests: ["Gardening", "Seniors", "Parents", "Safety watch"] },
    items: [
      it("project", "Community garden", { summary: "Raised beds for 30 families.", status: "In progress", volunteers: 16 }),
      it("project", "Street lights on Elm", { summary: "Working with the district on repairs.", status: "Planning" }),
    ],
    events: [ev("c1", "Neighbors meeting", 3, 19, "Library"), ev("c2", "Park cleanup", 5, 9, "Maple Park"), ev("c3", "Potluck", 6, 16, "Community garden")],
    notices: [
      nt("c4", "Park cleanup this Saturday", "We need 6 more volunteers. Gloves and coffee provided!", 0),
      nt("c5", "Street lights on Elm", "The district replied — repairs start next week.", 1),
      nt("c6", "Lost cat — grey tabby", "Answers to 'Pixel'. Last seen near Maple & 3rd.", 3),
    ],
  },
  civic: {
    name: "Harbor District Civic Association",
    tagline: "Open meetings, clear information, responsive requests.",
    description: "A fictional civic association — not affiliated with any government.",
    city: "Harbor District",
    profile: { civicType: "Civic association", jurisdiction: "Harbor District", chair: "A. Thompson", meetingFrequency: "Monthly" },
    items: [
      it("initiative", "Safer crossings", { summary: "New crosswalks near schools.", status: "In progress" }),
      it("initiative", "Green lots", { summary: "Turning empty lots into pocket parks.", status: "Planning" }),
      it("initiative", "Youth council", { summary: "A voice for residents under 25.", status: "Launched" }),
      it("document", "Annual report (sample)", { fileUrl: "https://example.org/report.pdf", publishedOn: inDays(-30).slice(0, 10) }),
      it("document", "Bylaws (sample)", { fileUrl: "https://example.org/bylaws.pdf" }),
      it("directory", "Member services", { contact: "+1 555 010 0200", hours: "Mon–Fri 9–5" }),
      it("directory", "Requests desk", { contact: "requests@example.org", hours: "Mon–Fri 9–5" }),
    ],
    events: [ev("v1", "Budget priorities — public meeting", 8, 18, "City library")],
    notices: [nt("v2", "Public meeting on budget priorities", "All residents are welcome.", 2), nt("v3", "Survey: park improvements", "Share your ideas until the end of the month.", 9)],
  },
  clubs: {
    name: "Westbrook Alumni Association",
    tagline: "Stay connected. Open doors for each other.",
    description: "Alumni who meet, mentor and support each other since 1986.",
    city: "Westbrook",
    profile: { clubType: "Alumni association", annualDues: 60, committees: ["Events", "Mentoring", "Finance"] },
    items: [
      it("level", "Student", { price: 15, period: "Year", benefits: "Events at member price\nMentoring program" }),
      it("level", "Regular", { price: 60, period: "Year", benefits: "All events\nMember directory\nDigital badge" }),
      it("level", "Gold", { price: 150, period: "Year", benefits: "Everything in Regular\nAnnual dinner seat\nCommittee voting" }),
      it("highlight", "E. Wong", { quote: "The mentoring program changed my career.", role: "Class of 2009" }),
      it("highlight", "P. Silva", { quote: "I found my first job through a member.", role: "Class of 2018" }),
    ],
    events: [ev("l1", "Annual dinner", 7, 19, "Harbor Hotel")],
    notices: [],
  },
  arts: {
    name: "Lumière Arts Collective",
    tagline: "Art that moves the city.",
    description: "Exhibitions, performances and the artists behind them.",
    city: "Port-au-Prince",
    profile: { artsType: "Cultural center", disciplines: ["Painting", "Music", "Dance"], venue: "Lumière Hall", season: "Winter season" },
    items: [
      it("artist", "Céline Augustin", { discipline: "Painter" }),
      it("artist", "Marc-Henri Paul", { discipline: "Sculptor" }),
      it("artist", "Ayo Bello", { discipline: "Musician" }),
      it("artist", "Lina Moreau", { discipline: "Dancer" }),
      it("exhibition", "Winter Light", { summary: "Paintings by Céline Augustin.", opensOn: inDays(20).slice(0, 10) }),
      it("exhibition", "Iron & Water", { summary: "Sculpture from recycled metal.", opensOn: inDays(-10).slice(0, 10) }),
    ],
    events: [ev("a1", "Rara Nights", 6, 20, "Lumière Hall"), ev("a2", "Kompa Strings", 13, 20, "Garden Stage")],
    notices: [],
  },
  health: {
    name: "Harmony Wellness Center",
    tagline: "Care for body and mind, under one roof.",
    description: "Nutrition, physiotherapy, movement and counseling.",
    city: "Miami, FL",
    profile: { healthType: "Wellness center", opens: "07:00", closes: "19:00", booking: "Every service" },
    items: [
      it("service", "Nutrition", { summary: "Personal nutrition plans.", duration: "45 min", price: 60 }),
      it("service", "Physiotherapy", { duration: "60 min", price: 85 }),
      it("service", "Yoga", { duration: "60 min", price: 20 }),
      it("service", "Counseling", { duration: "50 min", price: 90 }),
      it("specialist", "Dr. Ana Rivera", { specialty: "Nutrition" }),
      it("specialist", "Jules Lambert", { specialty: "Physiotherapy" }),
      it("specialist", "Sita Patel", { specialty: "Yoga" }),
      it("specialist", "Dr. Omar Ali", { specialty: "Counseling" }),
      it("program", "8-week strength", { summary: "Small-group training.", schedule: "Starts next month" }),
      it("program", "Stress less", { summary: "Evening workshop series.", schedule: "Wednesdays 6 PM" }),
      it("resource", "Healthy sleep guide", { summary: "Sample article" }),
    ],
    events: [],
    notices: [],
  },
  youth: {
    name: "Bright Futures Youth Center",
    tagline: "Where every child can grow.",
    description: "Programs for ages 5–18 and their families.",
    city: "Atlanta, GA",
    profile: { youthType: "Youth organization", ageGroups: ["5–8", "9–12", "13–15", "16–18"], guardianConsent: "Required" },
    items: [
      it("program", "Homework club", { ages: "9–12", schedule: "Mon–Thu 3:30 PM", spots: 4 }),
      it("program", "Arts studio", { ages: "5–8", schedule: "Sat 10:00 AM", spots: 10 }),
      it("program", "Coding camp", { ages: "13–15", schedule: "Winter break", spots: 0 }),
      it("program", "Football", { ages: "9–12", schedule: "Wed 4:00 PM", spots: 6 }),
      it("program", "Teen mentoring", { ages: "16–18", schedule: "Biweekly", spots: 8 }),
      it("resource", "Homework tips", { summary: "Sample guide" }),
    ],
    events: [ev("y1", "Family day", 5, 11, "Bright Futures Center")],
    notices: [],
  },
  technology: {
    name: "Nexa Labs",
    tagline: "APIs and tools built for emerging markets.",
    description: "Developer-first payments, dashboards and offline mobile tools.",
    city: "Austin, TX",
    profile: { techType: "Startup", focus: ["Web", "Mobile", "Data"] },
    items: [
      it("solution", "Fintech", { summary: "Payments and reconciliation." }),
      it("solution", "Retail", { summary: "Inventory and analytics." }),
      it("solution", "NGOs", { summary: "Offline data collection." }),
      it("product", "Nexa Pay", { summary: "Payments API for local businesses." }),
      it("product", "Nexa Insights", { summary: "Dashboards from your data in minutes." }),
      it("product", "Nexa Edge", { summary: "Offline-first mobile toolkit." }),
      it("doc", "Quickstart", { url: "https://example.org/docs/quickstart" }),
      it("doc", "Authentication", { url: "https://example.org/docs/auth" }),
      it("job", "Frontend Engineer", { location: "Remote", employment: "Full time" }),
      it("job", "Developer Advocate", { location: "Austin", employment: "Full time" }),
    ],
    events: [ev("t1", "APIs 101 — online workshop", 4, 17, "Online")],
    notices: [],
  },
  environment: {
    name: "Green Earth Alliance",
    tagline: "Protecting forests, rivers and the people who depend on them.",
    description: "Reforestation, river cleanups and school gardens.",
    city: "Kenscoff",
    profile: { envType: "Conservation group", focusAreas: ["Reforestation", "Rivers", "Education"], region: "Southeast" },
    items: [
      it("project", "Ridge reforestation", { summary: "18,000 trees planted on the ridge.", location: "Kenscoff", lat: 18.45, lng: -72.28, progress: 70 }),
      it("project", "River cleanup", { summary: "Monthly cleanups with schools.", location: "Grise River", lat: 18.55, lng: -72.22, progress: 40 }),
      it("project", "School gardens", { summary: "Gardens in 9 schools.", location: "Pétion-Ville", lat: 18.51, lng: -72.29, progress: 85 }),
      it("campaign", "25,000 trees", { summary: "Plant a tree for $3.", goal: 75000, raised: 52000 }),
      it("impact", "Trees planted", { value: "18,420" }),
      it("impact", "Waste collected", { value: "4.2 t" }),
      it("impact", "Volunteers", { value: "260" }),
    ],
    events: [ev("e1", "Tree planting day", 7, 7, "Kenscoff")],
    notices: [],
  },
  other: {
    name: "Makers Collective",
    tagline: "A space to learn, build and share.",
    description: "Workshops, co-working and a friendly community of makers.",
    city: "Denver, CO",
    profile: { otherType: "Cooperative", focus: "Workshops and co-working" },
    items: [
      it("service", "Workshops", { summary: "Hands-on learning.", price: 25 }),
      it("service", "Co-working", { summary: "Shared space.", price: 120 }),
      it("page", "House rules", { body: "Be kind. Clean up after yourself.\n\nAsk before using shared tools." }),
    ],
    events: [ev("o1", "Members meetup", 3, 18, "Main hall")],
    notices: [nt("o2", "Holiday hours", "Closed on public holidays.", 4)],
  },
};

/** Showcase slug → category id. */
export const SLUG_CATEGORY: Record<string, string> = { church: "faith", community: "social" };
export const categoryOfSlug = (slug: string) => SLUG_CATEGORY[slug] ?? slug;

/** A demonstration website (fictional organization). */
export function sampleSite(category: string, opts: { heroImage?: string | null; features?: string[]; name?: string; profile?: Record<string, unknown> } = {}): SiteData {
  const s = SAMPLES[category] ?? SAMPLES.other;
  const name = opts.name?.trim() || s.name;
  const features = opts.features ?? defaultFeatures(category);
  return {
    org: { id: `demo-${category}`, name, initials: initialsOf(name), tagline: s.tagline, description: s.description, city: s.city, email: "demo@example.org", phone: "+1 (555) 010-0100" },
    category,
    features,
    profile: { ...s.profile, ...(opts.profile ?? {}) },
    items: s.items,
    events: s.events,
    notices: s.notices,
    media: [],
    color: CATEGORY_COLORS[category]?.[0] ?? "#0965cb",
    colorDark: CATEGORY_COLORS[category]?.[1] ?? "#071d49",
    heroImage: opts.heroImage ?? null,
    giving: categoryDef(category).features.some((f) => f.key === "giving") && features.includes("giving"),
    demo: true,
  };
}
