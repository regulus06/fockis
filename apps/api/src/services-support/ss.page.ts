/**
 * The public Services & Support page: its original design (the reference
 * supplied by Fockis LLC) and the validation of every edit. The page is a
 * structured list of known section types — never HTML or scripts — so the
 * editor can change texts, images, colors, icons, links and order safely.
 */

export type Config = Record<string, any>;

/** Icons the editor may choose (rendered by the web app). */
export const ICONS = [
  "briefcase", "headset", "folder-search", "book-open", "messages", "calendar", "building", "globe", "store", "church", "graduation", "cart", "qr",
  "palette", "settings", "megaphone", "grid", "shield", "clipboard", "phone", "check-circle", "sparkles", "mail", "map-pin", "users", "life-buoy", "wrench", "rocket", "lock", "monitor", "wifi",
] as const;
export const SECTION_TYPES = ["hero", "primary_cards", "secondary_cards", "org_banner", "services_faq", "how_it_works", "cta", "text"] as const;
export const SOCIAL = ["facebook", "youtube", "x", "instagram", "linkedin", "tiktok", "whatsapp"] as const;

const HEX = /^#[0-9a-f]{6}$/i;
/** In-app destination: /path?query#hash only. */
const PATH = /^\/(?!\/)[A-Za-z0-9/_\-.~%?=&#:]*$/;
/** Images uploaded through Fockis media, or the built-in defaults. */
const IMAGE = /^(\/uploads\/media\/[A-Za-z0-9/_\-.]+\.(png|jpe?g|gif|webp)|\/support-assets\/[a-z0-9\-]+\.(svg|png|webp))$/i;
const HTTPS = /^https:\/\/[A-Za-z0-9.\-]+(:\d+)?(\/[^\s<>"']*)?$/;

const str = (v: unknown, max: number, d = ""): string => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max) : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const num = (v: unknown, d: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : d;
};
const color = (v: unknown, d: string) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : d);
const icon = (v: unknown, d: string) => ((ICONS as readonly string[]).includes(String(v)) ? String(v) : d);
const path = (v: unknown, d: string) => (typeof v === "string" && PATH.test(v.trim()) && !/javascript:/i.test(v) ? v.trim().slice(0, 300) : d);
const image = (v: unknown, d = "") => (typeof v === "string" && (v === "" || IMAGE.test(v)) ? v : d);
const id = (v: unknown, fallback: string) => (typeof v === "string" && /^[a-z0-9_-]{1,40}$/i.test(v) ? v : fallback);

export function defaultPage(): Config {
  return {
    toolbar: { label: "Admin Editable Page", text: "All titles, texts, images, services, FAQs and contact information can be edited in the App Admin Center." },
    logoUrl: "",
    nav: {
      title: "Fockis Services & Support",
      items: [
        { id: "home", label: "Home", to: "/support", visible: true },
        { id: "services", label: "Services", to: "/support/services", visible: true },
        { id: "help", label: "Help Center", to: "/support/help-center", visible: true },
        { id: "track", label: "Track Request", to: "/support/track", visible: true },
        { id: "contact", label: "Contact Us", to: "/support/contact", visible: true },
      ],
      signIn: "Sign In",
    },
    appearance: {
      primary: "#1450c8",
      primaryDark: "#0b2f8a",
      navy: "#0b1f4d",
      gold: "#f5b70f",
      pageBg: "#ffffff",
      heading: "#0b1f4d",
      text: "#1f2a44",
      cardBorder: "#d9e2f1",
      blueSoft: "#eaf2ff",
      goldSoft: "#fff6dc",
      radius: 14,
      font: "Inter",
      maxWidth: 1340,
      spacing: 20,
    },
    seo: {
      title: "Fockis Services & Support — Official Fockis Support Center",
      description: "Get professional services and technical assistance directly from the Fockis team.",
      ogTitle: "",
      ogDescription: "",
      ogImage: "",
      canonical: "",
      index: true,
    },
    sections: [
      {
        id: "hero",
        type: "hero",
        visible: true,
        eyebrow: "OFFICIAL FOCKIS SERVICES & SUPPORT CENTER",
        heading: "We're here to help you.",
        description: "Get professional services and technical assistance directly from the Fockis team.",
        searchPlaceholder: "Search Fockis services, support, guides and answers...",
        searchButton: "Search",
        imageUrl: "/support-assets/support-agent.svg",
        imageAlt: "Fockis support representative",
        backgroundUrl: "",
        gradientFrom: "#0a2a8f",
        gradientTo: "#1d5fe0",
        curves: true,
        imagePosition: "right",
        height: 188,
      },
      {
        id: "primary",
        type: "primary_cards",
        visible: true,
        cards: [
          { id: "request", title: "Request Professional Services", text: "Let the Fockis team create, configure or improve your digital presence.", button: "Request a Service", to: "/support/request-service", icon: "briefcase", tone: "blue", visible: true },
          { id: "ticket", title: "Submit a Fockis Support Ticket", text: "Report technical problems with the Fockis platform, your account or your page.", button: "Submit a Ticket", to: "/support/submit-ticket", icon: "headset", tone: "gold", visible: true },
        ],
      },
      {
        id: "secondary",
        type: "secondary_cards",
        visible: true,
        cards: [
          { id: "track", title: "Track My Fockis Request", text: "Check the status of your service request or support ticket.", to: "/support/track", icon: "folder-search", visible: true },
          { id: "help", title: "Fockis Help Center", text: "Guides, tutorials and frequently asked questions.", to: "/support/help-center", icon: "book-open", visible: true },
          { id: "contact", title: "Contact Fockis Team", text: "Have a question? Get in touch with the Fockis Support team.", to: "/support/contact", icon: "messages", visible: true },
          { id: "consult", title: "Schedule a Consultation", text: "Book a time to discuss your needs with our team.", to: "/support/consultations", icon: "calendar", visible: true },
        ],
      },
      {
        id: "org",
        type: "org_banner",
        visible: true,
        icon: "building",
        heading: "Looking for support from your organization or business?",
        text: "For membership, attendance, events, products or internal inquiries, please contact the corresponding organization, church, business or school directly.",
        button: "Find Your Organization or Business",
        to: "/support/find-organization",
      },
      {
        id: "services_faq",
        type: "services_faq",
        visible: true,
        servicesHeading: "Our Professional Services",
        servicesText: "Helping individuals, businesses and organizations grow on Fockis.",
        faqHeading: "Frequently Asked Questions",
        faqIds: [],
        faqLimit: 5,
      },
      {
        id: "how",
        type: "how_it_works",
        visible: true,
        heading: "How it works",
        background: "#eef4ff",
        steps: [
          { id: "s1", title: "Submit your request", text: "Tell us what you need.", icon: "clipboard" },
          { id: "s2", title: "Our team contacts you", text: "We will review your request and reach out soon.", icon: "phone" },
          { id: "s3", title: "We assist you", text: "We work with you until your request is completed.", icon: "check-circle" },
        ],
      },
      {
        id: "cta",
        type: "cta",
        visible: true,
        heading: "Ready to get started?",
        text: "Request a professional service or submit a Fockis support ticket today.",
        primaryButton: "Request a Service",
        primaryTo: "/support/request-service",
        secondaryButton: "Submit a Ticket",
        secondaryTo: "/support/submit-ticket",
        imageUrl: "/support-assets/devices.svg",
        gradientFrom: "#0a2a8f",
        gradientTo: "#1d5fe0",
      },
    ],
    footer: {
      text: "Connecting people, businesses and organizations.",
      links: [
        { label: "About Us", to: "/about" },
        { label: "Privacy Policy", to: "/policies/privacy" },
        { label: "Terms of Service", to: "/policies/terms" },
        { label: "Contact Us", to: "/support/contact" },
      ],
      social: [],
      company: "Fockis LLC",
    },
    contact: { supportEmail: "", servicesEmail: "", phone: "", whatsapp: "", hours: "", address: "", languages: "English, Français, Kreyòl, Español" },
  };
}

function cleanCard(c: any, i: number, primary: boolean) {
  return {
    id: id(c?.id, `c${i + 1}`),
    title: str(c?.title, 90),
    text: str(c?.text, 240),
    ...(primary ? { button: str(c?.button, 40, "Open"), tone: c?.tone === "gold" ? "gold" : "blue" } : {}),
    to: path(c?.to, "/support"),
    icon: icon(c?.icon, "sparkles"),
    visible: bool(c?.visible, true),
  };
}

function cleanSection(s: any, i: number): Config | null {
  const type = String(s?.type ?? "");
  if (!(SECTION_TYPES as readonly string[]).includes(type)) return null;
  const base = { id: id(s?.id, `${type}-${i}`), type, visible: bool(s?.visible, true) };
  const d = defaultPage().sections.find((x: Config) => x.type === type) ?? {};
  switch (type) {
    case "hero":
      return {
        ...base,
        eyebrow: str(s.eyebrow, 90, d.eyebrow),
        heading: str(s.heading, 90, d.heading),
        description: str(s.description, 240),
        searchPlaceholder: str(s.searchPlaceholder, 90, d.searchPlaceholder),
        searchButton: str(s.searchButton, 30, "Search"),
        imageUrl: image(s.imageUrl, d.imageUrl),
        imageAlt: str(s.imageAlt, 120, d.imageAlt),
        backgroundUrl: image(s.backgroundUrl, ""),
        gradientFrom: color(s.gradientFrom, d.gradientFrom),
        gradientTo: color(s.gradientTo, d.gradientTo),
        curves: bool(s.curves, true),
        imagePosition: ["right", "left", "hidden"].includes(s.imagePosition) ? s.imagePosition : "right",
        height: num(s.height, 188, 140, 420),
      };
    case "primary_cards":
      return { ...base, cards: (Array.isArray(s.cards) ? s.cards : []).slice(0, 4).map((c: any, j: number) => cleanCard(c, j, true)) };
    case "secondary_cards":
      return { ...base, cards: (Array.isArray(s.cards) ? s.cards : []).slice(0, 8).map((c: any, j: number) => cleanCard(c, j, false)) };
    case "org_banner":
      return { ...base, icon: icon(s.icon, "building"), heading: str(s.heading, 120), text: str(s.text, 300), button: str(s.button, 50, d.button), to: path(s.to, d.to), background: color(s.background, "#fff6dc") };
    case "services_faq":
      return {
        ...base,
        servicesHeading: str(s.servicesHeading, 80, d.servicesHeading),
        servicesText: str(s.servicesText, 200),
        faqHeading: str(s.faqHeading, 80, d.faqHeading),
        faqIds: (Array.isArray(s.faqIds) ? s.faqIds : []).map(String).filter((x: string) => /^[a-f0-9]{24}$/i.test(x)).slice(0, 20),
        faqLimit: num(s.faqLimit, 5, 1, 20),
      };
    case "how_it_works":
      return {
        ...base,
        heading: str(s.heading, 60, d.heading),
        background: color(s.background, "#eef4ff"),
        steps: (Array.isArray(s.steps) ? s.steps : []).slice(0, 6).map((x: any, j: number) => ({ id: id(x?.id, `s${j + 1}`), title: str(x?.title, 60), text: str(x?.text, 160), icon: icon(x?.icon, "check-circle") })),
      };
    case "cta":
      return {
        ...base,
        heading: str(s.heading, 80, d.heading),
        text: str(s.text, 200),
        primaryButton: str(s.primaryButton, 40, d.primaryButton),
        primaryTo: path(s.primaryTo, d.primaryTo),
        secondaryButton: str(s.secondaryButton, 40, d.secondaryButton),
        secondaryTo: path(s.secondaryTo, d.secondaryTo),
        imageUrl: image(s.imageUrl, d.imageUrl),
        gradientFrom: color(s.gradientFrom, d.gradientFrom),
        gradientTo: color(s.gradientTo, d.gradientTo),
      };
    case "text":
      return { ...base, heading: str(s.heading, 120), body: str(s.body, 3000), background: color(s.background, "#ffffff") };
  }
  return null;
}

/** Validates a whole page configuration (unknown keys are dropped). */
export function cleanPage(input: any): Config {
  const d = defaultPage();
  const a = input?.appearance ?? {};
  const sections = (Array.isArray(input?.sections) ? input.sections : d.sections).slice(0, 30).map(cleanSection).filter(Boolean) as Config[];
  const seen = new Set<string>();
  for (const s of sections) {
    while (seen.has(s.id)) s.id = `${s.id}-2`.slice(0, 40);
    seen.add(s.id);
  }
  return {
    toolbar: { label: str(input?.toolbar?.label, 40, d.toolbar.label), text: str(input?.toolbar?.text, 200, d.toolbar.text) },
    logoUrl: image(input?.logoUrl, ""),
    nav: {
      title: str(input?.nav?.title, 60, d.nav.title),
      signIn: str(input?.nav?.signIn, 30, "Sign In"),
      items: (Array.isArray(input?.nav?.items) ? input.nav.items : d.nav.items).slice(0, 10).map((x: any, i: number) => ({ id: id(x?.id, `n${i}`), label: str(x?.label, 40), to: path(x?.to, "/support"), visible: bool(x?.visible, true) })),
    },
    appearance: {
      primary: color(a.primary, d.appearance.primary),
      primaryDark: color(a.primaryDark, d.appearance.primaryDark),
      navy: color(a.navy, d.appearance.navy),
      gold: color(a.gold, d.appearance.gold),
      pageBg: color(a.pageBg, d.appearance.pageBg),
      heading: color(a.heading, d.appearance.heading),
      text: color(a.text, d.appearance.text),
      cardBorder: color(a.cardBorder, d.appearance.cardBorder),
      blueSoft: color(a.blueSoft, d.appearance.blueSoft),
      goldSoft: color(a.goldSoft, d.appearance.goldSoft),
      radius: num(a.radius, 14, 0, 32),
      font: ["Inter", "Poppins", "Montserrat", "Roboto", "Open Sans", "system-ui"].includes(a.font) ? a.font : "Inter",
      maxWidth: num(a.maxWidth, 1340, 960, 1600),
      spacing: num(a.spacing, 20, 8, 64),
    },
    seo: {
      title: str(input?.seo?.title, 120, d.seo.title),
      description: str(input?.seo?.description, 300, d.seo.description),
      ogTitle: str(input?.seo?.ogTitle, 120),
      ogDescription: str(input?.seo?.ogDescription, 300),
      ogImage: image(input?.seo?.ogImage, ""),
      canonical: typeof input?.seo?.canonical === "string" && (input.seo.canonical === "" || HTTPS.test(input.seo.canonical)) ? input.seo.canonical : "",
      index: bool(input?.seo?.index, true),
    },
    sections,
    footer: {
      text: str(input?.footer?.text, 200, d.footer.text),
      company: str(input?.footer?.company, 60, "Fockis LLC"),
      links: (Array.isArray(input?.footer?.links) ? input.footer.links : d.footer.links).slice(0, 10).map((l: any) => ({ label: str(l?.label, 40), to: path(l?.to, "/support") })).filter((l: any) => l.label),
      social: (Array.isArray(input?.footer?.social) ? input.footer.social : [])
        .slice(0, 10)
        .map((s: any) => ({ platform: (SOCIAL as readonly string[]).includes(s?.platform) ? s.platform : "", url: typeof s?.url === "string" && HTTPS.test(s.url) ? s.url.slice(0, 300) : "" }))
        .filter((s: any) => s.platform && s.url),
    },
    contact: {
      supportEmail: emailOr(input?.contact?.supportEmail),
      servicesEmail: emailOr(input?.contact?.servicesEmail),
      phone: str(input?.contact?.phone, 40),
      whatsapp: str(input?.contact?.whatsapp, 40),
      hours: str(input?.contact?.hours, 200),
      address: str(input?.contact?.address, 300),
      languages: str(input?.contact?.languages, 120, d.contact.languages),
    },
  };
}

function emailOr(v: unknown): string {
  const s = str(v, 200).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) ? s : "";
}

/** The ten initial professional services (seeded once; then edited in the catalog). */
export const DEFAULT_SERVICES = [
  ["website-creation", "Website Creation", "globe", "We design and build your Fockis website or page."],
  ["business-setup", "Business Setup", "store", "Set up your business page, products, hours and contact details."],
  ["church-organization-setup", "Church & Organization Setup", "church", "Configure your church or organization: members, ministries, services and giving."],
  ["education-academy", "Education & Academy", "graduation", "Create your school or academy, courses and enrollment."],
  ["online-store-setup", "Online Store Setup", "cart", "Open your online store with products, payments and delivery."],
  ["smart-check-in", "Smart Check-in", "qr", "Set up Smart Check-in screens and attendance for your services and events."],
  ["design-branding", "Design & Branding", "palette", "Logos, cover photos and a consistent look for your pages."],
  ["technical-assistance", "Technical Assistance", "settings", "Hands-on help configuring Fockis features."],
  ["digital-marketing", "Digital Marketing", "megaphone", "Reach more people with campaigns, posts and email."],
  ["other-services", "Other Services", "grid", "Tell us what you need and we will find the right solution."],
] as const;

/** The FAQs from the reference design (created as Help Center FAQs once). */
export const DEFAULT_FAQS = [
  ["ss-official-center", "Is this the official Fockis Support Center?", "Yes. This center is operated by Fockis LLC and handles official Fockis platform support and professional service requests."],
  ["ss-contact-my-organization", "Can I contact my church or organization through this page?", "For internal organization matters, including membership, attendance, events and ministry information, please use the support section of your organization's page."],
  ["ss-account-needed", "Do I need a Fockis account to request a service?", "No. Individuals, businesses and organizations can submit service requests without creating a Fockis account."],
  ["ss-track-request", "How can I track my request?", "Sign in to your Fockis account or use the secure tracking link provided in your confirmation email."],
  ["ss-when-contact", "When will someone contact me?", "Our team will review your request and contact you as soon as possible."],
  ["ss-organization-page-broken", "What if my organization page is not working?", "Submit an official Fockis technical support ticket so our team can investigate the problem."],
  ["ss-who-sees-ticket", "Who can see my Fockis support ticket?", "You and authorized Fockis support representatives. Organization administrators do not automatically have access to your official Fockis support tickets."],
] as const;
