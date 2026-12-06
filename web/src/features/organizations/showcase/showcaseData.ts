/**
 * showcaseData.ts — the 13 Fockis Organizations website models of the
 * Showcase & Demo Center (/organizations/showcase, /organizations/demo/:slug).
 *
 * EVERYTHING HERE IS FICTIONAL SAMPLE CONTENT. Demo organizations do not
 * exist in the database, demo pages never call the Fockis API, and every
 * demo action (donate, register, book, save) is simulated in the browser.
 *
 * `features.available` lists tools Fockis Organizations has today;
 * `features.planned` lists category tools shown in the demo that are not
 * built yet. The showcase labels the second list "Planned".
 */

import type { LucideIcon } from "lucide-react";
import { Cpu, Ellipsis, HandHeart, Landmark, Leaf, Palette, Church, Briefcase, Trophy, UsersRound, Users, HeartPulse } from "lucide-react";
import { FamilyIcon } from "../ui/orgIcons";
import { categoryDef } from "../categories/categoryConfig";
import { sitePages } from "../categories/CategoryWebsite";
import { sampleSite } from "../categories/demoContent";
import { typesForCategory, type PlatformCategory } from "../ui/orgTerminology";

export type DemoSlug =
  | "church"
  | "business"
  | "nonprofit"
  | "sports"
  | "community"
  | "civic"
  | "clubs"
  | "arts"
  | "health"
  | "youth"
  | "technology"
  | "environment"
  | "other";

export type FieldType = "text" | "textarea" | "select" | "multi" | "time" | "number" | "email" | "tel";

export interface DemoField {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
  placeholder?: string;
}

export interface DemoTable {
  title: string;
  columns: string[];
  rows: string[][];
}

export interface DemoModel {
  slug: DemoSlug;
  /** Platform category id (same ids as PLATFORM_CATEGORIES and the server). */
  category: string;
  icon: LucideIcon;
  /** Accent used by the illustrated cover and the demo site. */
  color: string;
  colorDark: string;
  /** Layout family, for the Details page. */
  layoutName: string;
  org: { name: string; initials: string; tagline: string; city: string };
  types: string[];
  pages: string[];
  portalName: string;
  create: { title: string; fields: DemoField[] }[];
  admin: {
    modules: string[];
    stats: { label: string; value: string; delta: string }[];
    chart: { label: string; values: number[] };
    table: DemoTable;
    calendar: { when: string; title: string }[];
    notifications: string[];
    quick: string[];
  };
  portal: { greeting: string; cards: { title: string; items: string[] }[] };
  features: { available: string[]; planned: string[] };
}

/** Tools every Fockis organization has today, whatever its category. */
export const SHARED_FEATURES = [
  "Public organization website",
  "Members, applications and roles & permissions",
  "Branches and locations",
  "Departments, ministries and groups",
  "Events with registration and paid tickets",
  "Attendance and QR check-in",
  "Service and activity schedules",
  "Media library",
  "Livestreams (Fockis Live and Fockis Meeting)",
  "Announcements and messages",
  "Member ID badges",
  "Organization domain (name.fockis.com)",
  "Requests & inquiries",
  "Visitor follow-up and invitations",
];

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const CHART_LABELS = (() => {
  const m = new Date().getMonth();
  return Array.from({ length: 6 }, (_, i) => MONTH[(m - 5 + i + 12) % 12]);
})();

const common = (extra: DemoField[] = []): { title: string; fields: DemoField[] } => ({
  title: "Location & contact",
  fields: [
    { key: "country", label: "Country", type: "select", options: ["Haiti", "United States", "Canada", "France", "Dominican Republic", "Other"] },
    { key: "city", label: "City", type: "text", placeholder: "Ouanaminthe" },
    { key: "email", label: "Public email", type: "email", placeholder: "hello@example.org" },
    { key: "phone", label: "Public phone", type: "tel", placeholder: "+1 555 010 0000" },
    ...extra,
  ],
});

export const DEMO_MODELS: DemoModel[] = [
  {
    slug: "church",
    category: "faith",
    icon: Church,
    color: "#1f5fbf",
    colorDark: "#0b2a5b",
    layoutName: "Church website (the current Fockis church design)",
    org: { name: "Grace Harbor Church", initials: "GH", tagline: "A family of faith in the heart of the city.", city: "Ouanaminthe" },
    types: ["Church", "Ministry", "Mosque", "Synagogue", "Temple", "Fellowship", "Mission"],
    pages: ["Home", "About", "Services", "Ministries", "Sermons", "Events", "Give", "Visit"],
    portalName: "My Church",
    create: [
      { title: "Your church", fields: [
        { key: "name", label: "Church name", type: "text", placeholder: "Grace Harbor Church" },
        { key: "type", label: "Type", type: "select", options: ["Church", "Ministry", "Mission", "Fellowship", "Mosque", "Synagogue", "Temple"] },
        { key: "denomination", label: "Denomination", type: "select", options: ["Baptist", "Methodist", "Pentecostal", "Catholic", "Adventist", "Non-denominational", "Other"] },
        { key: "leader", label: "Pastor or religious leader", type: "text", placeholder: "Rev. Daniel Pierre" },
      ] },
      { title: "Worship", fields: [
        { key: "location", label: "Worship location", type: "text", placeholder: "12 Rue de la Paix" },
        { key: "service1", label: "Main service", type: "time", placeholder: "09:00" },
        { key: "service2", label: "Midweek service", type: "time", placeholder: "18:30" },
        { key: "ministries", label: "Ministries", type: "multi", options: ["Youth", "Women", "Men", "Choir", "Children", "Evangelism", "Prayer"] },
      ] },
      { title: "Membership", fields: [
        { key: "membership", label: "How do people join?", type: "select", options: ["Membership class then approval", "Approval by an administrator", "Open to everyone"] },
        { key: "size", label: "Members today", type: "number", placeholder: "250" },
      ] },
      common(),
    ],
    admin: {
      modules: ["Overview", "Members", "Ministries", "Sermons", "Giving", "Attendance", "Visitors", "Prayer requests", "Services"],
      stats: [
        { label: "Members", value: "412", delta: "+18 this month" },
        { label: "Sunday attendance", value: "286", delta: "+6% vs last month" },
        { label: "Giving this month", value: "$8,940", delta: "62 givers" },
        { label: "New visitors", value: "23", delta: "9 follow-ups due" },
      ],
      chart: { label: "Sunday attendance", values: [231, 248, 255, 262, 270, 286] },
      table: { title: "Recent members", columns: ["Name", "Ministry", "Joined", "Status"], rows: [
        ["Marie Joseph", "Choir", "Nov 28", "Active"], ["Jean Baptiste", "Youth", "Nov 24", "Active"], ["Rose Louis", "Women", "Nov 19", "Pending"], ["Paul Etienne", "Evangelism", "Nov 12", "Active"],
      ] },
      calendar: [ { when: "Sun 9:00 AM", title: "Sunday Worship Service" }, { when: "Wed 6:30 PM", title: "Bible Study" }, { when: "Sat 4:00 PM", title: "Youth Night" } ],
      notifications: ["3 new prayer requests", "Rose Louis asked to join", "Sunday service check-in opens at 8:30 AM"],
      quick: ["Add member", "Record attendance", "Post announcement", "Schedule service"],
    },
    portal: { greeting: "Welcome back, Marie", cards: [
      { title: "This week", items: ["Sunday Worship — 9:00 AM", "Choir rehearsal — Thu 7:00 PM"] },
      { title: "My ministries", items: ["Choir (member)", "Hospitality (volunteer)"] },
      { title: "My giving", items: ["November: $120", "Giving statement 2026"] },
    ] },
    features: { available: ["Service schedules with next-service countdown", "Ministries pages", "Sermons and media", "Online giving", "Prayer and visitor forms (Connect)", "Livestreamed services"], planned: [] },
  },
  {
    slug: "business",
    category: "business",
    icon: Briefcase,
    color: "#0f766e",
    colorDark: "#0b2e2b",
    layoutName: "Corporate split-screen",
    org: { name: "Northline Consulting Group", initials: "NC", tagline: "Strategy, operations and growth for ambitious teams.", city: "Columbus" },
    types: ["Company", "Agency", "Consulting firm", "Professional association", "Startup"],
    pages: ["Home", "Services", "Products", "Portfolio", "Team", "Careers", "Contact"],
    portalName: "Client Portal",
    create: [
      { title: "Your company", fields: [
        { key: "name", label: "Company name", type: "text", placeholder: "Northline Consulting Group" },
        { key: "industry", label: "Industry", type: "select", options: ["Consulting", "Finance", "Construction", "Retail", "Logistics", "Media", "Other"] },
        { key: "btype", label: "Business type", type: "select", options: ["LLC", "Corporation", "Sole proprietor", "Partnership", "Cooperative"] },
        { key: "reg", label: "Registration number", type: "text", placeholder: "Optional" },
      ] },
      { title: "What you offer", fields: [
        { key: "services", label: "Products and services", type: "textarea", placeholder: "Strategy workshops, operations audits…" },
        { key: "open", label: "Opens", type: "time", placeholder: "08:30" },
        { key: "close", label: "Closes", type: "time", placeholder: "17:30" },
        { key: "appointments", label: "Appointment availability", type: "select", options: ["Weekdays", "Weekdays and Saturday", "By request only"] },
      ] },
      common(),
    ],
    admin: {
      modules: ["Overview", "Customers", "Employees", "Products", "Services", "Appointments", "Invoices", "Business hours", "Analytics"],
      stats: [
        { label: "Active clients", value: "58", delta: "+4 this month" },
        { label: "Appointments this week", value: "21", delta: "3 today" },
        { label: "Open quotes", value: "7", delta: "$42,500 total" },
        { label: "Employees", value: "16", delta: "2 open roles" },
      ],
      chart: { label: "New clients", values: [5, 7, 6, 9, 8, 11] },
      table: { title: "Upcoming appointments", columns: ["Client", "Service", "When", "Status"], rows: [
        ["Atlas Freight", "Operations audit", "Mon 10:00", "Confirmed"], ["Bloom Retail", "Strategy session", "Mon 14:00", "Confirmed"], ["Kora Bank", "Quarterly review", "Tue 09:30", "Requested"], ["Vela Studio", "Workshop", "Wed 13:00", "Confirmed"],
      ] },
      calendar: [ { when: "Mon 10:00", title: "Atlas Freight — audit" }, { when: "Tue 09:30", title: "Kora Bank — review" }, { when: "Fri 16:00", title: "Team retrospective" } ],
      notifications: ["New quote request from Bloom Retail", "2 applications for Business Analyst", "Invoice #1042 paid"],
      quick: ["New appointment", "Send quote", "Add employee", "Update hours"],
    },
    portal: { greeting: "Hello, Atlas Freight", cards: [
      { title: "Appointments", items: ["Operations audit — Mon 10:00", "Follow-up call — Dec 18"] },
      { title: "Documents", items: ["Proposal v2 (PDF)", "Audit checklist"] },
      { title: "Messages", items: ["Northline: Your report is ready"] },
    ] },
    features: { available: ["Team members and roles", "Events and workshops with paid tickets", "Contact and request forms", "Media library for brochures and videos"], planned: ["Product catalog", "Appointment booking", "Quotes and invoices", "Careers and job applications", "Client portal documents"] },
  },
  {
    slug: "nonprofit",
    category: "nonprofit",
    icon: HandHeart,
    color: "#c2410c",
    colorDark: "#3b1606",
    layoutName: "Campaign-first humanitarian",
    org: { name: "Hope Bridge Foundation", initials: "HB", tagline: "Clean water, schools and health care for every community.", city: "Cap-Haïtien" },
    types: ["NGO", "Charity", "Foundation", "Humanitarian organization", "Volunteer organization"],
    pages: ["Home", "Mission", "Campaigns", "Projects", "Impact", "Volunteer", "Partners", "Donate"],
    portalName: "Volunteer & Donor Portal",
    create: [
      { title: "Your organization", fields: [
        { key: "name", label: "Organization name", type: "text", placeholder: "Hope Bridge Foundation" },
        { key: "ntype", label: "Nonprofit type", type: "select", options: ["NGO", "Charity", "Foundation", "Humanitarian", "Volunteer network"] },
        { key: "mission", label: "Mission", type: "textarea", placeholder: "Clean water and schools for rural communities." },
      ] },
      { title: "Your work", fields: [
        { key: "beneficiaries", label: "Beneficiaries", type: "multi", options: ["Children", "Families", "Elderly", "Farmers", "Patients", "Students"] },
        { key: "areas", label: "Areas of operation", type: "text", placeholder: "Nord-Est, Haiti" },
        { key: "programs", label: "Programs", type: "multi", options: ["Water", "Education", "Health", "Food", "Housing", "Emergency relief"] },
        { key: "goal", label: "Fundraising objective (USD)", type: "number", placeholder: "50000" },
      ] },
      common(),
    ],
    admin: {
      modules: ["Overview", "Donors", "Donations", "Campaigns", "Volunteers", "Projects", "Impact reports"],
      stats: [
        { label: "Raised this year", value: "$184,300", delta: "74% of goal" },
        { label: "Active campaigns", value: "4", delta: "1 ends this week" },
        { label: "Volunteers", value: "138", delta: "+12 this month" },
        { label: "Projects", value: "11", delta: "3 in progress" },
      ],
      chart: { label: "Donations (USD thousands)", values: [18, 22, 19, 31, 27, 36] },
      table: { title: "Recent donations", columns: ["Donor", "Campaign", "Amount", "Date"], rows: [
        ["A. Morel", "Clean Water 2026", "$250", "Dec 5"], ["Anonymous", "School Kits", "$40", "Dec 5"], ["L. Daniel", "Clean Water 2026", "$1,000", "Dec 4"], ["K. Ortiz", "Clinic Fund", "$75", "Dec 3"],
      ] },
      calendar: [ { when: "Sat 8:00 AM", title: "Well site visit — Ferrier" }, { when: "Dec 15", title: "Board meeting" }, { when: "Dec 20", title: "Holiday food drive" } ],
      notifications: ["Clean Water 2026 reached 80%", "5 new volunteer sign-ups", "Quarterly impact report due"],
      quick: ["New campaign", "Record donation", "Add volunteer shift", "Publish report"],
    },
    portal: { greeting: "Thank you, Ana", cards: [
      { title: "My volunteer shifts", items: ["Food drive — Dec 20, 8:00 AM", "Tutoring — every Tuesday"] },
      { title: "My donations", items: ["Clean Water 2026 — $50 monthly", "Receipt 2026 (PDF)"] },
      { title: "Impact", items: ["Your gifts helped fund 2 wells"] },
    ] },
    features: { available: ["Online donations", "Volunteer groups and schedules", "Events and fundraising galas with tickets", "Announcements for supporters"], planned: ["Campaign pages with progress bars", "Impact statistics dashboard", "Partner directory", "Donor receipts"] },
  },
  {
    slug: "sports",
    category: "sports",
    icon: Trophy,
    color: "#1d4ed8",
    colorDark: "#0a1640",
    layoutName: "Sports portal",
    org: { name: "Riverside United FC", initials: "RU", tagline: "One club. One city. One heartbeat.", city: "Columbus" },
    types: ["Sports club", "Team", "League", "Academy", "Recreation center"],
    pages: ["Home", "Matches", "Results", "Teams", "Players", "Standings", "Training", "Tickets", "Join"],
    portalName: "Player Portal",
    create: [
      { title: "Your club", fields: [
        { key: "name", label: "Club name", type: "text", placeholder: "Riverside United FC" },
        { key: "sport", label: "Sport type", type: "select", options: ["Football (soccer)", "Basketball", "Volleyball", "Baseball", "Athletics", "Martial arts", "Other"] },
        { key: "level", label: "Competition level", type: "select", options: ["Recreational", "Amateur league", "Semi-professional", "Professional", "Academy"] },
      ] },
      { title: "Teams & training", fields: [
        { key: "teams", label: "Teams", type: "multi", options: ["Senior men", "Senior women", "U19", "U16", "U13", "U10"] },
        { key: "coaches", label: "Head coach", type: "text", placeholder: "Coach Michel Durand" },
        { key: "ground", label: "Training location", type: "text", placeholder: "Riverside Park, Field 2" },
        { key: "ages", label: "Age groups", type: "multi", options: ["6–9", "10–13", "14–17", "18+", "Veterans"] },
      ] },
      common(),
    ],
    admin: {
      modules: ["Overview", "Teams", "Players", "Coaches", "Matches", "Training", "Competitions", "Tickets", "Attendance"],
      stats: [
        { label: "Players", value: "164", delta: "6 teams" },
        { label: "Next match", value: "Sat 3:00 PM", delta: "vs. Lakeside FC" },
        { label: "Tickets sold", value: "1,240", delta: "for Saturday" },
        { label: "Training attendance", value: "88%", delta: "last 4 weeks" },
      ],
      chart: { label: "Goals scored", values: [6, 9, 7, 11, 8, 12] },
      table: { title: "Senior team roster", columns: ["#", "Player", "Position", "Status"], rows: [
        ["1", "K. Baptiste", "Goalkeeper", "Fit"], ["4", "J. Morales", "Defender", "Fit"], ["8", "D. Okafor", "Midfielder", "Injured"], ["10", "L. Pierre", "Forward", "Fit"],
      ] },
      calendar: [ { when: "Tue 6:00 PM", title: "Senior training" }, { when: "Thu 6:00 PM", title: "U16 training" }, { when: "Sat 3:00 PM", title: "vs. Lakeside FC (home)" } ],
      notifications: ["Ticket sales passed 1,200", "D. Okafor marked injured", "U13 registration closes Friday"],
      quick: ["Add player", "Schedule match", "Record result", "Take attendance"],
    },
    portal: { greeting: "Hi, Leo #10", cards: [
      { title: "My schedule", items: ["Training — Tue 6:00 PM", "Match — Sat 3:00 PM (arrive 1:30)"] },
      { title: "My stats", items: ["8 goals · 5 assists", "11 matches played"] },
      { title: "Team messages", items: ["Coach: Bring white kits on Saturday"] },
    ] },
    features: { available: ["Teams as groups", "Training schedules", "Matches as events with tickets", "Attendance and check-in", "Player registration through membership applications"], planned: ["Live scoreboard", "Results and standings tables", "Player statistics"] },
  },
  {
    slug: "community",
    category: "social",
    icon: UsersRound,
    color: "#7c3aed",
    colorDark: "#2a1250",
    layoutName: "Community feed",
    org: { name: "Maple Street Neighbors", initials: "MS", tagline: "Good neighbors, stronger together.", city: "Columbus" },
    types: ["Community center", "Neighborhood association", "Social group", "Support group"],
    pages: ["Home", "Announcements", "Activities", "Groups", "Events", "Discussions", "Projects", "Join"],
    portalName: "Community Member Portal",
    create: [
      { title: "Your community", fields: [
        { key: "name", label: "Community name", type: "text", placeholder: "Maple Street Neighbors" },
        { key: "ctype", label: "Type", type: "select", options: ["Neighborhood association", "Community center", "Social group", "Support group"] },
        { key: "area", label: "Area served", type: "text", placeholder: "Maple Street & Elm District" },
      ] },
      { title: "Activities", fields: [
        { key: "groups", label: "Community groups", type: "multi", options: ["Gardening", "Seniors", "Parents", "Safety watch", "Book club", "Sports"] },
        { key: "meet", label: "Regular meeting", type: "text", placeholder: "First Monday, 7 PM" },
      ] },
      common(),
    ],
    admin: {
      modules: ["Overview", "Members", "Announcements", "Groups", "Events", "Projects", "Discussions"],
      stats: [
        { label: "Members", value: "327", delta: "+21 this month" },
        { label: "Groups", value: "8", delta: "2 new" },
        { label: "Events this month", value: "12", delta: "4 this week" },
        { label: "Project volunteers", value: "46", delta: "Park cleanup" },
      ],
      chart: { label: "Event attendance", values: [64, 71, 58, 90, 84, 102] },
      table: { title: "Community projects", columns: ["Project", "Lead", "Volunteers", "Status"], rows: [
        ["Park cleanup", "S. Alvarez", "24", "This Saturday"], ["Street lights", "R. Chen", "6", "In review"], ["Community garden", "M. Dupont", "16", "Growing"],
      ] },
      calendar: [ { when: "Mon 7:00 PM", title: "Monthly neighbors meeting" }, { when: "Sat 9:00 AM", title: "Park cleanup" }, { when: "Sun 4:00 PM", title: "Potluck" } ],
      notifications: ["New discussion: parking on Elm Street", "Park cleanup needs 6 more volunteers"],
      quick: ["Post announcement", "Create event", "Start a group", "New project"],
    },
    portal: { greeting: "Welcome, Sam", cards: [
      { title: "My groups", items: ["Gardening", "Safety watch"] },
      { title: "Coming up", items: ["Park cleanup — Sat 9:00 AM", "Potluck — Sun 4:00 PM"] },
      { title: "Discussions", items: ["Parking on Elm Street (12 replies)"] },
    ] },
    features: { available: ["Announcements", "Groups with their own pages", "Events and RSVPs", "Member directory"], planned: ["Discussion threads", "Project tracker"] },
  },
  {
    slug: "civic",
    category: "civic",
    icon: Landmark,
    color: "#334155",
    colorDark: "#0f172a",
    layoutName: "Formal institutional portal",
    org: { name: "Lakeview Civic Association", initials: "LC", tagline: "Fictional demonstration — not a government body.", city: "Lakeview" },
    types: ["Civic association", "Political organization", "Advocacy group", "Public-affairs organization"],
    pages: ["Home", "Leadership", "Notices", "Initiatives", "Meetings", "Documents", "Directory", "Requests"],
    portalName: "Member Portal",
    create: [
      { title: "Your organization", fields: [
        { key: "name", label: "Organization name", type: "text", placeholder: "Lakeview Civic Association" },
        { key: "ctype", label: "Type", type: "select", options: ["Civic association", "Political organization", "Advocacy group", "Public-affairs organization"] },
        { key: "jurisdiction", label: "Area of work", type: "text", placeholder: "Lakeview district" },
      ] },
      { title: "Leadership & meetings", fields: [
        { key: "president", label: "President or chair", type: "text", placeholder: "A. Thompson" },
        { key: "meetings", label: "Public meetings", type: "select", options: ["Monthly", "Quarterly", "As needed"] },
        { key: "requests", label: "Accept community requests online", type: "select", options: ["Yes", "No"] },
      ] },
      common(),
    ],
    admin: {
      modules: ["Overview", "Members", "Notices", "Initiatives", "Meetings", "Documents", "Community requests"],
      stats: [
        { label: "Members", value: "1,082", delta: "+40 this quarter" },
        { label: "Open requests", value: "17", delta: "5 new" },
        { label: "Active initiatives", value: "6", delta: "2 near completion" },
        { label: "Next public meeting", value: "Dec 14", delta: "City library" },
      ],
      chart: { label: "Community requests", values: [22, 18, 25, 31, 27, 29] },
      table: { title: "Community requests", columns: ["Reference", "Topic", "Received", "Status"], rows: [
        ["CR-1042", "Street lighting", "Dec 4", "In review"], ["CR-1041", "Park bench repair", "Dec 3", "Assigned"], ["CR-1038", "Bus stop shelter", "Nov 29", "Answered"],
      ] },
      calendar: [ { when: "Dec 14, 6:00 PM", title: "Public meeting — budget priorities" }, { when: "Dec 18", title: "Committee: transport" } ],
      notifications: ["5 new community requests", "Draft notice awaiting approval"],
      quick: ["Publish notice", "Schedule meeting", "Upload document", "Answer request"],
    },
    portal: { greeting: "Welcome, member", cards: [
      { title: "My requests", items: ["CR-1042 Street lighting — In review"] },
      { title: "Upcoming meetings", items: ["Dec 14 — Budget priorities"] },
      { title: "Documents", items: ["2026 Annual report (sample)"] },
    ] },
    features: { available: ["Leadership page", "Announcements as public notices", "Meetings as events", "Requests & inquiries", "Committees as departments"], planned: ["Document library with categories", "Public service directory"] },
  },
  {
    slug: "clubs",
    category: "clubs",
    icon: Users,
    color: "#0369a1",
    colorDark: "#082f49",
    layoutName: "Membership-focused",
    org: { name: "Harborview Alumni Club", initials: "HA", tagline: "Lifelong friendships, real opportunities.", city: "Boston" },
    types: ["Social club", "Professional association", "Alumni association", "Rotary-style club", "Hobby club"],
    pages: ["Home", "Benefits", "Membership", "Committees", "Meetings", "Activities", "Members", "Apply"],
    portalName: "Member Portal",
    create: [
      { title: "Your club", fields: [
        { key: "name", label: "Club name", type: "text", placeholder: "Harborview Alumni Club" },
        { key: "ctype", label: "Type", type: "select", options: ["Alumni association", "Professional association", "Social club", "Hobby club"] },
      ] },
      { title: "Membership", fields: [
        { key: "levels", label: "Membership levels", type: "multi", options: ["Student", "Regular", "Gold", "Lifetime", "Honorary"] },
        { key: "dues", label: "Annual dues (USD)", type: "number", placeholder: "60" },
        { key: "committees", label: "Committees", type: "multi", options: ["Events", "Mentoring", "Finance", "Communications"] },
      ] },
      common(),
    ],
    admin: {
      modules: ["Overview", "Members", "Applications", "Levels", "Committees", "Meetings", "Activities"],
      stats: [
        { label: "Members", value: "684", delta: "92% renewed" },
        { label: "Applications", value: "14", delta: "awaiting review" },
        { label: "Committees", value: "5", delta: "38 volunteers" },
        { label: "Next meeting", value: "Dec 11", delta: "Annual dinner" },
      ],
      chart: { label: "New members", values: [12, 9, 15, 18, 14, 21] },
      table: { title: "Applications", columns: ["Name", "Level", "Class of", "Status"], rows: [
        ["N. Grant", "Regular", "2014", "Pending"], ["P. Silva", "Student", "2027", "Pending"], ["E. Wong", "Gold", "2006", "Approved"],
      ] },
      calendar: [ { when: "Dec 11, 7:00 PM", title: "Annual dinner" }, { when: "Jan 8", title: "Mentoring kick-off" } ],
      notifications: ["14 applications waiting", "Annual dinner: 120 registrations"],
      quick: ["Review applications", "Create activity", "Message members", "Issue badges"],
    },
    portal: { greeting: "Hello, Evelyn", cards: [
      { title: "My membership", items: ["Gold member since 2019", "Renews Jan 1"] },
      { title: "My committees", items: ["Mentoring (chair)"] },
      { title: "Coming up", items: ["Annual dinner — Dec 11"] },
    ] },
    features: { available: ["Membership applications and approvals", "Member ID badges", "Committees as departments", "Events with paid tickets"], planned: ["Membership levels with automatic dues"] },
  },
  {
    slug: "arts",
    category: "arts",
    icon: Palette,
    color: "#be185d",
    colorDark: "#3f0a24",
    layoutName: "Editorial magazine & gallery",
    org: { name: "Lumière Arts Collective", initials: "LA", tagline: "Art that moves the city.", city: "Port-au-Prince" },
    types: ["Gallery", "Cultural center", "Theater", "Music group", "Dance company", "Museum"],
    pages: ["Home", "Artists", "Gallery", "Exhibitions", "Performances", "Programs", "Tickets"],
    portalName: "Artist Portal",
    create: [
      { title: "Your organization", fields: [
        { key: "name", label: "Name", type: "text", placeholder: "Lumière Arts Collective" },
        { key: "atype", label: "Type", type: "select", options: ["Gallery", "Cultural center", "Theater", "Music group", "Dance company", "Museum"] },
        { key: "disciplines", label: "Disciplines", type: "multi", options: ["Painting", "Sculpture", "Music", "Dance", "Theater", "Photography", "Film"] },
      ] },
      { title: "Programs", fields: [
        { key: "season", label: "Current season", type: "text", placeholder: "Winter 2026" },
        { key: "venue", label: "Main venue", type: "text", placeholder: "Lumière Hall" },
      ] },
      common(),
    ],
    admin: {
      modules: ["Overview", "Artists", "Exhibitions", "Performances", "Programs", "Tickets", "Gallery"],
      stats: [
        { label: "Artists", value: "37", delta: "4 new" },
        { label: "Visitors this month", value: "2,940", delta: "+15%" },
        { label: "Tickets sold", value: "812", delta: "3 shows" },
        { label: "Artworks", value: "268", delta: "in the gallery" },
      ],
      chart: { label: "Visitors (hundreds)", values: [18, 21, 19, 24, 26, 29] },
      table: { title: "Upcoming performances", columns: ["Show", "Venue", "Date", "Seats left"], rows: [
        ["Rara Nights", "Lumière Hall", "Dec 12", "42"], ["Kompa Strings", "Garden Stage", "Dec 19", "110"], ["Winter Light", "Gallery 2", "Jan 9", "—"],
      ] },
      calendar: [ { when: "Dec 12, 8:00 PM", title: "Rara Nights" }, { when: "Dec 19, 7:30 PM", title: "Kompa Strings" } ],
      notifications: ["Rara Nights almost sold out", "New artist application"],
      quick: ["Add artist", "New exhibition", "Upload artworks", "Open ticket sales"],
    },
    portal: { greeting: "Bonjour, Céline", cards: [
      { title: "My works", items: ["12 artworks in Winter Light"] },
      { title: "Rehearsals", items: ["Thu 6:00 PM — Lumière Hall"] },
      { title: "Messages", items: ["Curator: Hanging starts Jan 5"] },
    ] },
    features: { available: ["Photo galleries in the media library", "Performances as events with tickets", "Artists as members with profiles"], planned: ["Seat selection for tickets", "Exhibition pages"] },
  },
  {
    slug: "health",
    category: "health",
    icon: HeartPulse,
    color: "#0891b2",
    colorDark: "#083344",
    layoutName: "Appointment-first",
    org: { name: "Clearwater Wellness Center", initials: "CW", tagline: "Care that fits your life.", city: "Miami" },
    types: ["Clinic", "Wellness center", "Fitness center", "Health organization", "Counseling center"],
    pages: ["Home", "Services", "Specialists", "Hours", "Book", "Programs", "Resources"],
    portalName: "Client Portal",
    create: [
      { title: "Your center", fields: [
        { key: "name", label: "Name", type: "text", placeholder: "Clearwater Wellness Center" },
        { key: "htype", label: "Type", type: "select", options: ["Clinic", "Wellness center", "Fitness center", "Counseling center", "Health organization"] },
        { key: "services", label: "Services", type: "multi", options: ["Nutrition", "Physiotherapy", "Yoga", "Counseling", "Check-ups", "Fitness coaching"] },
      ] },
      { title: "Hours & booking", fields: [
        { key: "open", label: "Opens", type: "time", placeholder: "07:00" },
        { key: "close", label: "Closes", type: "time", placeholder: "19:00" },
        { key: "booking", label: "Online booking", type: "select", options: ["Every service", "Some services", "Phone only"] },
      ] },
      common(),
    ],
    admin: {
      modules: ["Overview", "Appointments", "Specialists", "Services", "Programs", "Hours", "Resources"],
      stats: [
        { label: "Appointments today", value: "34", delta: "6 open slots" },
        { label: "Specialists", value: "9", delta: "2 on leave" },
        { label: "Program members", value: "218", delta: "+11" },
        { label: "Satisfaction", value: "4.8/5", delta: "sample rating" },
      ],
      chart: { label: "Appointments", values: [520, 560, 548, 610, 640, 672] },
      table: { title: "Today's schedule (fictional clients)", columns: ["Time", "Service", "Specialist", "Status"], rows: [
        ["09:00", "Nutrition consult", "Dr. A. Rivera", "Checked in"], ["09:30", "Physiotherapy", "J. Lambert", "Confirmed"], ["10:00", "Yoga class", "S. Patel", "6 / 12"],
      ] },
      calendar: [ { when: "Today 9:00", title: "Nutrition consults" }, { when: "Wed 6:00 PM", title: "Stress management workshop" } ],
      notifications: ["3 new booking requests", "Dr. Rivera's Friday is full"],
      quick: ["New appointment", "Add specialist", "Edit hours", "Publish resource"],
    },
    portal: { greeting: "Hello, Jordan", cards: [
      { title: "My appointments", items: ["Physiotherapy — Thu 9:30", "Yoga — Sat 10:00"] },
      { title: "My programs", items: ["8-week strength program (week 3)"] },
      { title: "Resources", items: ["Healthy sleep guide (sample)"] },
    ] },
    features: { available: ["Services and opening hours (schedules)", "Workshops as events", "Educational resources in the media library"], planned: ["Online appointment booking with specialists", "Service search"] },
  },
  {
    slug: "youth",
    category: "youth",
    icon: FamilyIcon,
    color: "#16a34a",
    colorDark: "#052e16",
    layoutName: "Program discovery & registration",
    org: { name: "Bright Futures Youth Center", initials: "BF", tagline: "Every child, every chance.", city: "Jacmel" },
    types: ["Youth organization", "Family center", "Mentorship program", "Children's organization", "Parent association"],
    pages: ["Home", "Programs", "Family", "Mentorship", "Schedule", "Register", "Resources"],
    portalName: "Family Portal",
    create: [
      { title: "Your organization", fields: [
        { key: "name", label: "Name", type: "text", placeholder: "Bright Futures Youth Center" },
        { key: "ytype", label: "Type", type: "select", options: ["Youth organization", "Family center", "Mentorship program", "Parent association"] },
        { key: "ages", label: "Age groups", type: "multi", options: ["5–8", "9–12", "13–15", "16–18", "Parents"] },
      ] },
      { title: "Programs", fields: [
        { key: "programs", label: "Programs", type: "multi", options: ["Homework club", "Sports", "Arts", "Mentoring", "Coding", "Summer camp"] },
        { key: "guardian", label: "Guardian consent required", type: "select", options: ["Yes", "No"] },
      ] },
      common(),
    ],
    admin: {
      modules: ["Overview", "Programs", "Participants", "Families", "Mentors", "Schedules", "Registrations"],
      stats: [
        { label: "Participants", value: "212", delta: "fictional records" },
        { label: "Programs", value: "9", delta: "3 with waitlists" },
        { label: "Mentors", value: "28", delta: "all background-checked" },
        { label: "Registrations", value: "47", delta: "this month" },
      ],
      chart: { label: "Program attendance", values: [140, 152, 149, 168, 171, 185] },
      table: { title: "Program registrations", columns: ["Program", "Age", "Spots", "Status"], rows: [
        ["Homework club", "9–12", "4 left", "Open"], ["Coding camp", "13–15", "Waitlist", "Full"], ["Arts studio", "5–8", "10 left", "Open"],
      ] },
      calendar: [ { when: "Mon–Thu 3:30 PM", title: "Homework club" }, { when: "Sat 10:00 AM", title: "Family day" } ],
      notifications: ["Coding camp has a waitlist of 8", "2 mentor applications"],
      quick: ["New program", "Approve registration", "Message families", "Take attendance"],
    },
    portal: { greeting: "Welcome, Joseph family", cards: [
      { title: "My children", items: ["Child A — Homework club", "Child B — Arts studio"] },
      { title: "This week", items: ["Family day — Sat 10:00 AM"] },
      { title: "Forms", items: ["Photo consent — signed"] },
    ] },
    features: { available: ["Programs as groups", "Activity schedules", "Event registration with guardian information", "Attendance"], planned: ["Family accounts with linked children", "Waitlists per program"] },
  },
  {
    slug: "technology",
    category: "technology",
    icon: Cpu,
    color: "#4f46e5",
    colorDark: "#0b0a2e",
    layoutName: "Technology product showcase",
    org: { name: "Nexa Labs", initials: "NL", tagline: "Software that ships. Teams that grow.", city: "Austin" },
    types: ["Technology company", "Startup", "Developer community", "Innovation hub"],
    pages: ["Home", "Solutions", "Products", "Projects", "Docs", "Workshops", "Careers", "Portal"],
    portalName: "Developer Portal",
    create: [
      { title: "Your company", fields: [
        { key: "name", label: "Name", type: "text", placeholder: "Nexa Labs" },
        { key: "ttype", label: "Type", type: "select", options: ["Technology company", "Startup", "Developer community", "Innovation hub"] },
        { key: "stack", label: "Focus", type: "multi", options: ["Web", "Mobile", "AI", "Cloud", "Security", "Data"] },
      ] },
      { title: "Products", fields: [
        { key: "products", label: "Products", type: "textarea", placeholder: "Nexa Pay, Nexa Insights…" },
        { key: "docs", label: "Documentation link", type: "text", placeholder: "https://docs.example.org" },
      ] },
      common(),
    ],
    admin: {
      modules: ["Overview", "Products", "Projects", "Workshops", "Clients", "Team", "Careers"],
      stats: [
        { label: "Active clients", value: "41", delta: "+3" },
        { label: "Projects", value: "12", delta: "4 shipping this month" },
        { label: "Workshop seats", value: "180", delta: "2 workshops" },
        { label: "Open roles", value: "5", delta: "63 applicants" },
      ],
      chart: { label: "Deployments", values: [42, 51, 48, 63, 70, 77] },
      table: { title: "Projects", columns: ["Project", "Client", "Stage", "Due"], rows: [
        ["Payments API", "Kora Bank", "Testing", "Dec 20"], ["Insights v2", "Internal", "Build", "Jan 15"], ["Mobile app", "Bloom Retail", "Design", "Feb 2"],
      ] },
      calendar: [ { when: "Thu 5:00 PM", title: "Workshop: APIs 101" }, { when: "Dec 20", title: "Payments API release" } ],
      notifications: ["Payments API passed security review", "18 seats left for APIs 101"],
      quick: ["New project", "Schedule workshop", "Post a job", "Invite client"],
    },
    portal: { greeting: "Hi, Priya", cards: [
      { title: "My projects", items: ["Payments API — testing"] },
      { title: "API keys", items: ["Sandbox key (sample, not real)"] },
      { title: "Workshops", items: ["APIs 101 — Thu 5:00 PM"] },
    ] },
    features: { available: ["Workshops as events with tickets", "Team members and roles", "Media for product demos"], planned: ["Product pages", "Documentation hub", "Careers", "Developer portal"] },
  },
  {
    slug: "environment",
    category: "environment",
    icon: Leaf,
    color: "#15803d",
    colorDark: "#052e16",
    layoutName: "Environmental editorial & projects",
    org: { name: "Green Ridge Conservancy", initials: "GR", tagline: "Protecting forests, rivers and the people who depend on them.", city: "Kenscoff" },
    types: ["Conservation group", "Environmental association", "Climate organization", "Sustainability initiative"],
    pages: ["Home", "Mission", "Projects", "Map", "Campaigns", "Impact", "Volunteer", "Activities"],
    portalName: "Volunteer Portal",
    create: [
      { title: "Your organization", fields: [
        { key: "name", label: "Name", type: "text", placeholder: "Green Ridge Conservancy" },
        { key: "etype", label: "Type", type: "select", options: ["Conservation group", "Environmental association", "Climate organization", "Sustainability initiative"] },
        { key: "focus", label: "Focus areas", type: "multi", options: ["Reforestation", "Rivers", "Coasts", "Waste", "Energy", "Education"] },
      ] },
      { title: "Projects", fields: [
        { key: "region", label: "Project region", type: "text", placeholder: "Massif de la Selle" },
        { key: "target", label: "Trees to plant this year", type: "number", placeholder: "25000" },
      ] },
      common(),
    ],
    admin: {
      modules: ["Overview", "Projects", "Campaigns", "Volunteers", "Activities", "Impact reports"],
      stats: [
        { label: "Trees planted", value: "18,420", delta: "74% of goal" },
        { label: "Projects", value: "7", delta: "3 regions" },
        { label: "Volunteers", value: "260", delta: "+30 this month" },
        { label: "Waste collected", value: "4.2 t", delta: "this year" },
      ],
      chart: { label: "Trees planted (hundreds)", values: [21, 26, 30, 34, 39, 44] },
      table: { title: "Projects", columns: ["Project", "Region", "Progress", "Lead"], rows: [
        ["Ridge reforestation", "Kenscoff", "68%", "M. Félix"], ["River cleanup", "Grise River", "40%", "T. Noel"], ["School gardens", "Pétion-Ville", "85%", "A. Jean"],
      ] },
      calendar: [ { when: "Sat 7:00 AM", title: "Tree planting day" }, { when: "Dec 22", title: "River cleanup" } ],
      notifications: ["Planting day: 64 volunteers registered", "Impact report draft ready"],
      quick: ["New project", "Plan activity", "Add volunteers", "Publish report"],
    },
    portal: { greeting: "Thanks, Tania", cards: [
      { title: "My activities", items: ["Tree planting — Sat 7:00 AM"] },
      { title: "My impact", items: ["112 trees planted", "3 cleanups"] },
      { title: "Messages", items: ["Bring gloves and water"] },
    ] },
    features: { available: ["Activities as events with registration", "Volunteer groups", "Announcements", "Donations"], planned: ["Project map", "Impact report pages", "Campaign progress"] },
  },
  {
    slug: "other",
    category: "other",
    icon: Ellipsis,
    color: "#0965cb",
    colorDark: "#071d49",
    layoutName: "Flexible modular",
    org: { name: "Summit Collective", initials: "SC", tagline: "Built your way — pages, services and members in one place.", city: "Montreal" },
    types: ["Independent organization", "Cooperative", "Network", "Custom organization"],
    pages: ["Home", "About", "Services", "Events", "Media", "Membership", "News", "Contact"],
    portalName: "Member Portal",
    create: [
      { title: "Your organization", fields: [
        { key: "name", label: "Name", type: "text", placeholder: "Summit Collective" },
        { key: "otype", label: "Type", type: "select", options: ["Independent organization", "Cooperative", "Network", "Other"] },
        { key: "modules", label: "Pages to turn on", type: "multi", options: ["Services", "Events", "Media", "Membership", "News", "Shop (planned)"] },
      ] },
      common(),
    ],
    admin: {
      modules: ["Overview", "Pages", "Members", "Services", "Events", "Media", "Announcements"],
      stats: [
        { label: "Members", value: "156", delta: "+9" },
        { label: "Pages", value: "8", delta: "2 drafts" },
        { label: "Events", value: "5", delta: "this month" },
        { label: "Media", value: "74", delta: "items" },
      ],
      chart: { label: "Website visits (hundreds)", values: [9, 11, 10, 14, 15, 17] },
      table: { title: "Pages", columns: ["Page", "Visibility", "Updated", "Status"], rows: [
        ["Home", "Public", "Dec 2", "Published"], ["Services", "Public", "Nov 30", "Published"], ["Members area", "Members", "Nov 21", "Draft"],
      ] },
      calendar: [ { when: "Dec 9", title: "Members meetup" }, { when: "Dec 16", title: "Open house" } ],
      notifications: ["Members area is still a draft"],
      quick: ["New page", "Add member", "Create event", "Upload media"],
    },
    portal: { greeting: "Welcome, member", cards: [
      { title: "Coming up", items: ["Members meetup — Dec 9"] },
      { title: "Announcements", items: ["New services page is live"] },
      { title: "My profile", items: ["Member since 2024"] },
    ] },
    features: { available: ["Public website with optional sections", "Members, events, media and announcements"], planned: ["Fully custom pages"] },
  },
];

/*
 * The Showcase describes what organizations REALLY receive: types, creation
 * fields, tools, pages and admin menu come from the category configuration
 * (category-config.data.ts) that the creation wizard, API and websites use.
 */
const SHOWCASE_TYPE: Record<string, FieldType> = { money: "number", date: "text", datetime: "text", url: "text" };
for (const m of DEMO_MODELS) {
  const def = categoryDef(m.category);
  const types = typesForCategory(m.category as PlatformCategory).map((t) => t.label);
  if (types.length) m.types = types;
  m.create = [
    {
      title: "About your organization",
      fields: def.profile.map((f) => ({ key: f.key, label: f.label + (f.required ? " *" : ""), type: SHOWCASE_TYPE[f.type] ?? (f.type as FieldType), options: f.options, placeholder: f.placeholder })),
    },
    ...m.create.slice(-1),
  ];
  m.features = { ...m.features, available: def.features.map((f) => f.label) };
  if (m.slug !== "church") {
    m.pages = sitePages(sampleSite(m.category)).map((p) => p.label);
    m.portalName = def.portal;
    m.admin = { ...m.admin, modules: ["Dashboard", ...def.kinds.map((k) => k.plural), "Website & tools"] };
  }
}

/** Page key for a demo link (?page=) — real demos use the website's page keys. */
export function demoPageKey(m: DemoModel, label: string): string | null {
  if (label === "Home" || label === m.pages[0]) return null;
  if (m.slug === "church") return label;
  return sitePages(sampleSite(m.category)).find((p) => p.label === label)?.key ?? null;
}

export const modelBySlug = (slug?: string) => DEMO_MODELS.find((m) => m.slug === slug);

/** Steps of the guided tour (titles and text keys live in showcaseText). */
export const TOUR_STEPS = 13;
