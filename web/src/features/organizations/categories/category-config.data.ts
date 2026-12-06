/**
 * category-config.data.ts — THE category configuration of Fockis Organizations.
 *
 * The same file lives in the API (apps/api/src/org/categories/) and in the web
 * app (web/src/features/organizations/categories/). Keep both copies identical
 * (the API test "category config is identical in API and web" checks it).
 *
 * For each of the 13 categories:
 *   layout          public website layout
 *   profile         category-specific creation fields (saved on the organization)
 *   features        tools the organization can turn on (defaults on creation)
 *   kinds           category records managed by the organization (services,
 *                   products, campaigns, matches, players…), validated by the API
 *   portal          name of the member / customer portal
 *
 * Plain data only: no imports, no functions.
 */

export type FieldType = "text" | "textarea" | "number" | "money" | "date" | "datetime" | "select" | "multi" | "url" | "time";

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
  required?: boolean;
  /** Never shown on the public website (e.g. registration numbers). */
  private?: boolean;
  placeholder?: string;
  max?: number;
}

export interface KindDef {
  kind: string;
  label: string;
  plural: string;
  /** Label of the title field ("Name" for people, "Title" otherwise). */
  titleLabel: string;
  fields: FieldDef[];
  /** Shown on the public website when published. */
  publicDefault: boolean;
  /** Feature key that turns this kind on. */
  feature: string;
}

export interface FeatureDef {
  key: string;
  label: string;
  default: boolean;
  /** Fockis module that already exists (events, media, giving…) vs a category record kind. */
  source: "core" | "kind";
}

export interface CategoryDef {
  id: string;
  layout: string;
  portal: string;
  profile: FieldDef[];
  features: FeatureDef[];
  kinds: KindDef[];
}

const core = (key: string, label: string, on = true): FeatureDef => ({ key, label, default: on, source: "core" });
const kindFeature = (key: string, label: string, on = true): FeatureDef => ({ key, label, default: on, source: "kind" });

const T = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type: "text", max: 160, ...extra });
const TA = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type: "textarea", max: 4000, ...extra });
const N = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type: "number", ...extra });
const M = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type: "money", ...extra });
const D = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type: "date", ...extra });
const DT = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type: "datetime", ...extra });
const S = (key: string, label: string, options: string[], extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type: "select", options, ...extra });
const MU = (key: string, label: string, options: string[], extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type: "multi", options, ...extra });
const U = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type: "url", max: 500, ...extra });
const TM = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type: "time", ...extra });

const SUMMARY = TA("summary", "Short description", { max: 600 });
const IMAGE = U("imageUrl", "Image link");

export const CATEGORY_CONFIG: CategoryDef[] = [
  {
    id: "faith",
    layout: "faith",
    portal: "My Church",
    profile: [
      S("denomination", "Denomination or tradition", ["Baptist", "Methodist", "Pentecostal", "Catholic", "Adventist", "Anglican", "Non-denominational", "Islam", "Judaism", "Hinduism", "Buddhism", "Other"], { required: true }),
      T("leader", "Pastor or religious leader", { required: true }),
      T("worshipLocation", "Worship location"),
      TM("mainService", "Main weekly service time"),
      MU("ministries", "Ministries", ["Youth", "Women", "Men", "Choir", "Children", "Evangelism", "Prayer", "Missions"]),
      S("membership", "How people join", ["Membership class then approval", "Approval by an administrator", "Open to everyone"]),
    ],
    features: [core("services", "Service schedules"), core("ministries", "Ministries"), core("sermons", "Sermons & media"), core("giving", "Online giving"), core("prayer", "Prayer requests"), core("visits", "Plan a visit"), core("events", "Events"), core("live", "Livestream"), core("attendance", "Attendance")],
    kinds: [],
  },
  {
    id: "business",
    layout: "business",
    portal: "Client Portal",
    profile: [
      S("industry", "Industry", ["Consulting", "Finance", "Construction", "Retail", "Logistics", "Media", "Technology", "Hospitality", "Health", "Other"], { required: true }),
      S("businessType", "Business type", ["LLC", "Corporation", "Sole proprietor", "Partnership", "Cooperative"], { required: true }),
      T("registrationNumber", "Registration number", { private: true }),
      TM("opens", "Opens"),
      TM("closes", "Closes"),
      S("appointments", "Appointment availability", ["Weekdays", "Weekdays and Saturday", "By request only"]),
    ],
    features: [kindFeature("services", "Services"), kindFeature("products", "Products"), kindFeature("portfolio", "Portfolio"), kindFeature("careers", "Careers"), core("appointments", "Appointment requests"), core("quotes", "Quote requests"), core("team", "Our team"), core("events", "Events & workshops")],
    kinds: [
      { kind: "service", label: "Service", plural: "Services", titleLabel: "Service name", feature: "services", publicDefault: true, fields: [SUMMARY, M("price", "Starting price"), T("duration", "Duration")] },
      { kind: "product", label: "Product", plural: "Products", titleLabel: "Product name", feature: "products", publicDefault: true, fields: [SUMMARY, M("price", "Price"), IMAGE] },
      { kind: "portfolio", label: "Portfolio item", plural: "Portfolio", titleLabel: "Project", feature: "portfolio", publicDefault: true, fields: [SUMMARY, T("client", "Client"), IMAGE] },
      { kind: "job", label: "Job opening", plural: "Careers", titleLabel: "Job title", feature: "careers", publicDefault: true, fields: [T("location", "Location"), S("employment", "Employment", ["Full time", "Part time", "Contract", "Internship"]), SUMMARY] },
    ],
  },
  {
    id: "nonprofit",
    layout: "nonprofit",
    portal: "Volunteer & Donor Portal",
    profile: [
      S("nonprofitType", "Nonprofit type", ["NGO", "Charity", "Foundation", "Humanitarian", "Volunteer network"], { required: true }),
      TA("missionStatement", "Mission", { required: true, max: 800 }),
      MU("beneficiaries", "Beneficiaries", ["Children", "Families", "Elderly", "Farmers", "Patients", "Students", "Refugees"]),
      T("areas", "Areas of operation"),
      MU("programs", "Programs", ["Water", "Education", "Health", "Food", "Housing", "Emergency relief"]),
      M("fundraisingGoal", "Yearly fundraising objective"),
      T("registrationNumber", "Registration number", { private: true }),
    ],
    features: [kindFeature("campaigns", "Fundraising campaigns"), kindFeature("projects", "Projects"), kindFeature("volunteering", "Volunteer opportunities"), kindFeature("partners", "Partners"), kindFeature("impact", "Impact statistics"), core("giving", "Online donations"), core("events", "Events")],
    kinds: [
      { kind: "campaign", label: "Campaign", plural: "Campaigns", titleLabel: "Campaign name", feature: "campaigns", publicDefault: true, fields: [SUMMARY, M("goal", "Goal", { required: true }), M("raised", "Raised so far"), D("endsOn", "Ends on"), IMAGE] },
      { kind: "project", label: "Project", plural: "Projects", titleLabel: "Project name", feature: "projects", publicDefault: true, fields: [SUMMARY, T("location", "Location"), S("status", "Status", ["Planned", "In progress", "Completed"]), IMAGE] },
      { kind: "opportunity", label: "Volunteer opportunity", plural: "Volunteer opportunities", titleLabel: "Opportunity", feature: "volunteering", publicDefault: true, fields: [SUMMARY, T("schedule", "When"), N("spots", "Volunteers needed")] },
      { kind: "partner", label: "Partner", plural: "Partners", titleLabel: "Partner name", feature: "partners", publicDefault: true, fields: [U("url", "Website"), IMAGE] },
      { kind: "impact", label: "Impact figure", plural: "Impact", titleLabel: "Label (e.g. People helped)", feature: "impact", publicDefault: true, fields: [T("value", "Value (e.g. 12,480)", { required: true, max: 30 })] },
    ],
  },
  {
    id: "sports",
    layout: "sports",
    portal: "Player Portal",
    profile: [
      S("sport", "Sport", ["Football (soccer)", "Basketball", "Volleyball", "Baseball", "Athletics", "Martial arts", "Tennis", "Other"], { required: true }),
      S("level", "Competition level", ["Recreational", "Amateur league", "Semi-professional", "Professional", "Academy"], { required: true }),
      T("headCoach", "Head coach"),
      T("trainingGround", "Training location"),
      MU("ageGroups", "Age groups", ["6–9", "10–13", "14–17", "18+", "Veterans"]),
    ],
    features: [kindFeature("teams", "Teams"), kindFeature("players", "Players"), kindFeature("matches", "Matches & scoreboard"), kindFeature("standings", "Standings"), core("training", "Training schedule"), core("tickets", "Tickets (events)"), core("registration", "Player registration")],
    kinds: [
      { kind: "team", label: "Team", plural: "Teams", titleLabel: "Team name", feature: "teams", publicDefault: true, fields: [T("coach", "Coach"), T("ageGroup", "Age group"), SUMMARY] },
      { kind: "player", label: "Player", plural: "Players", titleLabel: "Player name", feature: "players", publicDefault: true, fields: [N("number", "Shirt number"), S("position", "Position", ["Goalkeeper", "Defender", "Midfielder", "Forward", "Guard", "Center", "Other"]), T("team", "Team"), IMAGE] },
      { kind: "match", label: "Match", plural: "Matches", titleLabel: "Opponent", feature: "matches", publicDefault: true, fields: [DT("startsAt", "Kick-off", { required: true }), S("homeAway", "Home or away", ["Home", "Away"]), T("venue", "Venue"), T("competition", "Competition"), S("status", "Status", ["Scheduled", "Live", "Final", "Postponed"]), N("scoreFor", "Our score"), N("scoreAgainst", "Their score")] },
      { kind: "standing", label: "Standing", plural: "Standings", titleLabel: "Team", feature: "standings", publicDefault: true, fields: [N("played", "Played"), N("won", "Won"), N("drawn", "Drawn"), N("lost", "Lost"), N("points", "Points", { required: true })] },
    ],
  },
  {
    id: "social",
    layout: "community",
    portal: "Community Member Portal",
    profile: [
      S("communityType", "Type", ["Neighborhood association", "Community center", "Social group", "Support group"], { required: true }),
      T("areaServed", "Area served", { required: true }),
      T("meetingRhythm", "Regular meeting"),
      MU("interests", "Community groups", ["Gardening", "Seniors", "Parents", "Safety watch", "Book club", "Sports"]),
    ],
    features: [kindFeature("projects", "Community projects"), core("announcements", "Announcements"), core("groups", "Groups"), core("events", "Activities & events"), core("membership", "Membership")],
    kinds: [{ kind: "project", label: "Community project", plural: "Community projects", titleLabel: "Project", feature: "projects", publicDefault: true, fields: [SUMMARY, S("status", "Status", ["Planning", "In progress", "Completed"]), N("volunteers", "Volunteers"), IMAGE] }],
  },
  {
    id: "civic",
    layout: "civic",
    portal: "Member Portal",
    profile: [
      S("civicType", "Type", ["Civic association", "Political organization", "Advocacy group", "Public-affairs organization"], { required: true }),
      T("jurisdiction", "Area of work", { required: true }),
      T("chair", "President or chair"),
      S("meetingFrequency", "Public meetings", ["Monthly", "Quarterly", "As needed"]),
    ],
    features: [kindFeature("initiatives", "Initiatives"), kindFeature("documents", "Documents"), kindFeature("directory", "Service directory"), core("notices", "Public notices (announcements)"), core("meetings", "Public meetings (events)"), core("requests", "Community requests")],
    kinds: [
      { kind: "initiative", label: "Initiative", plural: "Initiatives", titleLabel: "Initiative", feature: "initiatives", publicDefault: true, fields: [SUMMARY, S("status", "Status", ["Planning", "In progress", "Launched", "Completed"])] },
      { kind: "document", label: "Document", plural: "Documents", titleLabel: "Document title", feature: "documents", publicDefault: true, fields: [SUMMARY, U("fileUrl", "Document link", { required: true }), D("publishedOn", "Date")] },
      { kind: "directory", label: "Directory entry", plural: "Service directory", titleLabel: "Service", feature: "directory", publicDefault: true, fields: [T("contact", "Contact"), T("hours", "Hours")] },
    ],
  },
  {
    id: "clubs",
    layout: "clubs",
    portal: "Member Portal",
    profile: [
      S("clubType", "Type", ["Alumni association", "Professional association", "Social club", "Hobby club"], { required: true }),
      M("annualDues", "Annual dues"),
      MU("committees", "Committees", ["Events", "Mentoring", "Finance", "Communications"]),
    ],
    features: [kindFeature("levels", "Membership levels"), kindFeature("highlights", "Member highlights"), core("committees", "Committees"), core("meetings", "Meetings"), core("applications", "Membership applications"), core("badges", "Member badges")],
    kinds: [
      { kind: "level", label: "Membership level", plural: "Membership levels", titleLabel: "Level name", feature: "levels", publicDefault: true, fields: [M("price", "Price", { required: true }), S("period", "Billing period", ["Year", "Month", "Lifetime"]), TA("benefits", "Benefits (one per line)", { max: 1500 })] },
      { kind: "highlight", label: "Member highlight", plural: "Member highlights", titleLabel: "Member name", feature: "highlights", publicDefault: true, fields: [TA("quote", "Quote", { required: true, max: 400 }), T("role", "Role or class")] },
    ],
  },
  {
    id: "arts",
    layout: "arts",
    portal: "Artist Portal",
    profile: [
      S("artsType", "Type", ["Gallery", "Cultural center", "Theater", "Music group", "Dance company", "Museum"], { required: true }),
      MU("disciplines", "Disciplines", ["Painting", "Sculpture", "Music", "Dance", "Theater", "Photography", "Film"], { required: true }),
      T("venue", "Main venue"),
      T("season", "Current season"),
    ],
    features: [kindFeature("artists", "Artists"), kindFeature("exhibitions", "Exhibitions"), core("gallery", "Gallery (media)"), core("performances", "Performances & tickets (events)"), core("programs", "Cultural programs")],
    kinds: [
      { kind: "artist", label: "Artist", plural: "Artists", titleLabel: "Artist name", feature: "artists", publicDefault: true, fields: [T("discipline", "Discipline"), SUMMARY, IMAGE] },
      { kind: "exhibition", label: "Exhibition", plural: "Exhibitions", titleLabel: "Exhibition", feature: "exhibitions", publicDefault: true, fields: [SUMMARY, D("opensOn", "Opens"), D("closesOn", "Closes"), IMAGE] },
    ],
  },
  {
    id: "health",
    layout: "health",
    portal: "Client Portal",
    profile: [
      S("healthType", "Type", ["Clinic", "Wellness center", "Fitness center", "Counseling center", "Health organization"], { required: true }),
      TM("opens", "Opens"),
      TM("closes", "Closes"),
      S("booking", "Online appointment requests", ["Every service", "Some services", "Phone only"]),
      T("license", "License number", { private: true }),
    ],
    features: [kindFeature("services", "Services"), kindFeature("specialists", "Specialists"), kindFeature("programs", "Wellness programs"), kindFeature("resources", "Educational resources"), core("appointments", "Appointment requests"), core("hours", "Opening hours")],
    kinds: [
      { kind: "service", label: "Service", plural: "Services", titleLabel: "Service", feature: "services", publicDefault: true, fields: [SUMMARY, T("duration", "Duration"), M("price", "Price")] },
      { kind: "specialist", label: "Specialist", plural: "Specialists", titleLabel: "Name", feature: "specialists", publicDefault: true, fields: [T("specialty", "Specialty", { required: true }), SUMMARY, IMAGE] },
      { kind: "program", label: "Program", plural: "Wellness programs", titleLabel: "Program", feature: "programs", publicDefault: true, fields: [SUMMARY, T("schedule", "Schedule")] },
      { kind: "resource", label: "Resource", plural: "Resources", titleLabel: "Title", feature: "resources", publicDefault: true, fields: [SUMMARY, U("url", "Link")] },
    ],
  },
  {
    id: "youth",
    layout: "youth",
    portal: "Family Portal",
    profile: [
      S("youthType", "Type", ["Youth organization", "Family center", "Mentorship program", "Parent association"], { required: true }),
      MU("ageGroups", "Age groups", ["5–8", "9–12", "13–15", "16–18", "Parents"], { required: true }),
      S("guardianConsent", "Guardian consent for minors", ["Required", "Not required"], { required: true }),
    ],
    features: [kindFeature("programs", "Programs"), kindFeature("resources", "Family resources"), core("mentorship", "Mentorship"), core("events", "Family activities"), core("registration", "Program registration")],
    kinds: [
      { kind: "program", label: "Program", plural: "Programs", titleLabel: "Program", feature: "programs", publicDefault: true, fields: [SUMMARY, S("ages", "Ages", ["5–8", "9–12", "13–15", "16–18", "Parents", "All ages"]), T("schedule", "Schedule"), N("spots", "Spots available")] },
      { kind: "resource", label: "Resource", plural: "Resources", titleLabel: "Title", feature: "resources", publicDefault: true, fields: [SUMMARY, U("url", "Link")] },
    ],
  },
  {
    id: "technology",
    layout: "technology",
    portal: "Developer Portal",
    profile: [
      S("techType", "Type", ["Technology company", "Startup", "Developer community", "Innovation hub"], { required: true }),
      MU("focus", "Focus", ["Web", "Mobile", "AI", "Cloud", "Security", "Data"], { required: true }),
      U("docsUrl", "Documentation link"),
    ],
    features: [kindFeature("solutions", "Solutions"), kindFeature("products", "Products"), kindFeature("projects", "Projects"), kindFeature("docs", "Documentation"), kindFeature("careers", "Careers"), core("workshops", "Workshops (events)")],
    kinds: [
      { kind: "solution", label: "Solution", plural: "Solutions", titleLabel: "Solution", feature: "solutions", publicDefault: true, fields: [SUMMARY] },
      { kind: "product", label: "Product", plural: "Products", titleLabel: "Product", feature: "products", publicDefault: true, fields: [SUMMARY, U("url", "Product link"), IMAGE] },
      { kind: "project", label: "Project", plural: "Projects", titleLabel: "Project", feature: "projects", publicDefault: true, fields: [SUMMARY, T("client", "Client"), S("status", "Stage", ["Design", "Build", "Testing", "Live"]), IMAGE] },
      { kind: "doc", label: "Documentation page", plural: "Documentation", titleLabel: "Title", feature: "docs", publicDefault: true, fields: [SUMMARY, U("url", "Link", { required: true })] },
      { kind: "job", label: "Job opening", plural: "Careers", titleLabel: "Job title", feature: "careers", publicDefault: true, fields: [T("location", "Location"), S("employment", "Employment", ["Full time", "Part time", "Contract", "Internship"]), SUMMARY] },
    ],
  },
  {
    id: "environment",
    layout: "environment",
    portal: "Volunteer Portal",
    profile: [
      S("envType", "Type", ["Conservation group", "Environmental association", "Climate organization", "Sustainability initiative"], { required: true }),
      MU("focusAreas", "Focus areas", ["Reforestation", "Rivers", "Coasts", "Waste", "Energy", "Education"], { required: true }),
      T("region", "Main project region"),
    ],
    features: [kindFeature("projects", "Conservation projects & map"), kindFeature("campaigns", "Campaigns"), kindFeature("impact", "Impact report"), core("volunteering", "Volunteer activities (events)"), core("giving", "Donations")],
    kinds: [
      { kind: "project", label: "Project", plural: "Conservation projects", titleLabel: "Project", feature: "projects", publicDefault: true, fields: [SUMMARY, T("location", "Location"), N("lat", "Latitude"), N("lng", "Longitude"), N("progress", "Progress (%)"), IMAGE] },
      { kind: "campaign", label: "Campaign", plural: "Campaigns", titleLabel: "Campaign", feature: "campaigns", publicDefault: true, fields: [SUMMARY, M("goal", "Goal"), M("raised", "Raised so far"), D("endsOn", "Ends on")] },
      { kind: "impact", label: "Impact figure", plural: "Impact", titleLabel: "Label (e.g. Trees planted)", feature: "impact", publicDefault: true, fields: [T("value", "Value", { required: true, max: 30 })] },
    ],
  },
  {
    id: "other",
    layout: "other",
    portal: "Member Portal",
    profile: [S("otherType", "Type", ["Independent organization", "Cooperative", "Network", "Other"], { required: true }), T("focus", "What you do")],
    features: [kindFeature("services", "Services"), kindFeature("pages", "Custom pages"), core("events", "Events"), core("media", "Media"), core("membership", "Membership"), core("announcements", "Announcements")],
    kinds: [
      { kind: "service", label: "Service", plural: "Services", titleLabel: "Service", feature: "services", publicDefault: true, fields: [SUMMARY, M("price", "Price")] },
      { kind: "page", label: "Page", plural: "Custom pages", titleLabel: "Page title", feature: "pages", publicDefault: true, fields: [TA("body", "Content", { required: true, max: 8000 })] },
    ],
  },
];
