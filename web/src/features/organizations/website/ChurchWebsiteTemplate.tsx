/**
 * ChurchWebsiteTemplate.tsx
 * -----------------------------------------------------------------------------
 * The Fockis Church Website Template — the public website every church gets at
 * /organizations/:organizationId. Layout follows the Fockis Community Church
 * reference design:
 *
 *   sticky white header · full-width cover hero (welcome, slogan, opening
 *   status, mission line, I'm Visiting / Plan a Visit / Contact Us) with the
 *   floating "Next Service" card · floating quick-access bar · Service
 *   Schedule + Upcoming Events · Latest Sermons + Our Ministries · About +
 *   Mission & Vision + Prayer Request · Visit Us strip · Contact (info +
 *   form) · five-column navy footer
 *
 * The same layout serves every kind of organization: siteProfile.ts gives the
 * words and features (a church gets sermons, prayer requests and service
 * times; a business gets videos, a request card and opening hours).
 *
 * Everything shown comes from that church's own records (organization profile,
 * branches/service times, events, media, departments, announcements, follow
 * counts). Nothing is demo content: a section without data shows an empty
 * state, and admins get a hint about where to add it.
 *
 * Colours come from churchThemes.ts (Ocean Blue by default). `?theme=<id>`
 * in the URL previews another theme without saving anything.
 * -----------------------------------------------------------------------------
 */

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  Bell,
  BellRing,
  BookOpen,
  CalendarDays,
  ChevronRight,
  Church,
  Eye,
  HandHeart,
  HeartHandshake,
  IdCard,
  ImageIcon,
  LayoutDashboard,
  Loader2,
  QrCode,
  Mail,
  Map as MapIcon,
  MapPin,
  Music,
  Eye as EyeIcon,
  Target,
  HandCoins,
  Pencil,
  MessageSquareText,
  Phone,
  PlayCircle,
  Settings,
  Trash2,
  Upload,
  UserPlus,
  UsersRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type { FockisEvent } from "../../events/types/event.types";
import { mediaUrl, type FollowStatus, type PublicAnnouncement } from "../api/dashboardApi";
import type { MediaItem } from "../api/mediaApi";
import type { Department, LiveEvent, Organization } from "../types/organization.types";
import FockisFMark from "../ui/FockisFMark";
import ChurchSiteHeader, { ChurchLogo, brandLines } from "./ChurchSiteHeader";
import { churchTheme, churchThemeVars, DEFAULT_CHURCH_THEME } from "./churchThemes";
import { listLatestSermons, listLatestVideos, listPublicMinistries, type PublicMinistry } from "./publicSiteApi";
import { isChurchType, siteProfile } from "./siteProfile";
import { usePublicSeo } from "./usePublicSeo";
import { publicPath, publicSiteOrigin } from "./publicLinks";
import SocialIcons from "./SocialIcons";
import PageBrandingEditor from "../branding/PageBrandingEditor";
import { membersApi } from "../api/membersApi";
import MediaPlayerDialog, { type PlayableMedia } from "./MediaPlayerDialog";
import ContactChurchSection from "./ContactChurchSection";
import { HeroNextServiceCard, HomeScheduleCard, PublicOrganizationOpeningStatus, PublicTemporaryClosureNotice, ScheduleContextProvider, usePublicSchedule } from "../schedules/public/PublicScheduleParts";
import LiveServicesSection from "../live-center/LiveServicesSection";
import GiveDialog from "../giving/GiveDialog";
import GivingQrDialog from "../giving/GivingQrDialog";
import HeroBackgroundDialog, { HERO_KEY, HeroBackdrop, heroFromBranding, heroFromCover, removeHeroBackground, saveHeroBackground, type HeroBg } from "./HeroBackground";
import { usePageBranding } from "../branding/usePageBranding";
import { givingApi, type GivingInfo } from "../giving/givingApi";
import { adminCenterApi } from "../settings-center/adminCenterApi";
import PublicVisitorButton, { useConnectButton } from "../connect/PublicVisitorButton";
import "../styles/ChurchWebsite.scss";
import "../styles/ChurchHome.scss";

/* ============================================================================
 * Types
 * ========================================================================== */

export type ChurchSiteOrg = Organization & {
  bannerUrl?: string | null;
  bannerMediaType?: "image" | "video" | null;
  memberCount?: number;
  /** Optional saved theme id, when the server provides one. */
  websiteTheme?: string | null;
};

export interface ChurchSiteAccess {
  isOwner: boolean;
  isMember: boolean;
  isPending: boolean;
  isAdmin: boolean;
}

export interface ChurchWebsiteTemplateProps {
  org: ChurchSiteOrg;
  signedIn: boolean;
  access: ChurchSiteAccess;
  events: FockisEvent[];
  /** Departments the viewer may see (members). Guests get the public list. */
  departments: Department[];
  announcements: PublicAnnouncement[];
  live: LiveEvent | null;
  follow: FollowStatus | null;
  followBusy: boolean;
  onToggleFollow: () => void;
  /** Cover upload controls for admins, rendered in the admin strip. */
  adminTools?: ReactNode;
  /** Success / error message from the page. */
  notice?: ReactNode;
}

/* ============================================================================
 * Helpers
 * ========================================================================== */

/** Organization types that get church words and features (kept for existing imports). */
export { isChurchType };

const ABOUT_KEY = "website-about";

function safeUrl(value?: string | null): string | null {
  if (!value) return null;
  const v = value.trim();
  const withScheme = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withScheme);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function eventDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { month: "", day: "", line: "" };
  return {
    month: d.toLocaleDateString(undefined, { month: "short" }).toUpperCase(),
    day: String(d.getDate()),
    line: `${d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} • ${d.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    })}`,
  };
}

function shortDate(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function duration(seconds?: number | null): string {
  if (!seconds || seconds <= 0) return "";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/** "Sunday Worship – 10:00 AM" → { title, when }. Free text stays as the title. */
function splitServiceTime(raw: string): { title: string; when: string } {
  const text = raw.trim();
  const m = text.match(/^(.+?)\s*(?:[–—|]|\s-\s|:\s)\s*(.+)$/);
  if (m && /\d/.test(m[2])) return { title: m[1].trim(), when: m[2].trim() };
  return { title: text, when: "" };
}

function ministryIcon(name: string): LucideIcon {
  const t = name.toLowerCase();
  if (/music|worship|choir|praise/.test(t)) return Music;
  if (/pray/.test(t)) return HeartHandshake;
  if (/bible|study|school|teach/.test(t)) return BookOpen;
  if (/outreach|mission|evangel/.test(t)) return HandHeart;
  return UsersRound;
}


/** Light line drawing of praying hands (decoration of the prayer card). */
function PrayingHands({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M58 22c-3-6-10-5-11 2l-6 40c-1 7-6 12-12 16l-9 6 16 24 14-10c8-6 12-14 12-24V34" />
      <path d="M62 22c3-6 10-5 11 2l6 40c1 7 6 12 12 16l9 6-16 24-14-10c-8-6-12-14-12-24V34" />
      <path d="M60 34v52" />
      <path d="M14 112c14-4 30-4 46 0s32 4 46 0" opacity=".5" />
    </svg>
  );
}

function SectionHead({ icon: Icon, title, id, action }: { icon: LucideIcon; title: string; id: string; action?: ReactNode }) {
  return (
    <div className="cw-head">
      <h2 id={id}>
        <Icon aria-hidden="true" /> {title}
      </h2>
      {action}
    </div>
  );
}

/* ============================================================================
 * Component
 * ========================================================================== */

export default function ChurchWebsiteTemplate({
  org,
  signedIn,
  access,
  events,
  departments,
  announcements,
  live,
  follow,
  followBusy,
  onToggleFollow,
  adminTools,
  notice,
}: ChurchWebsiteTemplateProps): React.JSX.Element {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const theme = churchTheme(params.get("theme") || org.websiteTheme || DEFAULT_CHURCH_THEME);
  const profile = useMemo(() => siteProfile(org.organizationType), [org.organizationType]);
  const themeVars = useMemo(() => churchThemeVars(theme), [theme]);

  const [publicMinistries, setPublicMinistries] = useState<PublicMinistry[]>([]);
  const [sermons, setSermons] = useState<MediaItem[]>([]);
  const [sermonsLoading, setSermonsLoading] = useState(true);
  // Sermons play here in a player instead of opening (and downloading) the file.
  const [playing, setPlaying] = useState<PlayableMedia | null>(null);
  const play = (item: MediaItem) => {
    const url = mediaUrl(item.fileUrl);
    if (!url) return;
    setPlaying({
      title: item.title,
      subtitle: [item.speaker, shortDate(item.publishedAt ?? item.createdAt)].filter(Boolean).join(" • "),
      url,
      mediaType: item.mediaType,
      mimeType: item.mimeType,
      posterUrl: mediaUrl(item.thumbnailUrl),
      processing: item.processingStatus === "pending" || item.processingStatus === "processing",
    });
  };

  /* Hero background: saved in page branding ("website-hero"), editable by
     people with the Settings & Roles permission (checked by the server). */
  const branding = usePageBranding(org.id);
  const [bgDialog, setBgDialog] = useState<{ picker: boolean } | null>(null);
  const [pendingBg, setPendingBg] = useState<HeroBg | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [bgBusy, setBgBusy] = useState(false);
  const [bgNotice, setBgNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  useEffect(() => {
    if (!bgNotice) return;
    const t = window.setTimeout(() => setBgNotice(null), 5000);
    return () => window.clearTimeout(t);
  }, [bgNotice]);

  /* Give Online: whether this church accepts online gifts, and its funds. */
  // Settings & Roles → Quick Settings (what visitors see). Members and admins see everything.
  const [visibility, setVisibility] = useState<{ allowMembershipRequests: boolean; showLocationsPublicly: boolean; publicEvents: boolean; memberDirectory: boolean } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    adminCenterApi
      .publicSettings(org.id, controller.signal)
      .then((v) => !controller.signal.aborted && setVisibility(v))
      .catch(() => !controller.signal.aborted && setVisibility(null));
    return () => controller.abort();
  }, [org.id]);
  const insider = access.isMember || access.isAdmin;
  const showEvents = insider || visibility?.publicEvents !== false;
  const showLocations = insider || visibility?.showLocationsPublicly !== false;
  const joinOpen = visibility?.allowMembershipRequests !== false;

  const [giving, setGiving] = useState<GivingInfo | null>(null);
  const [giveOpen, setGiveOpen] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    givingApi
      .info(org.id, controller.signal)
      .then((info) => !controller.signal.aborted && setGiving(info))
      .catch(() => !controller.signal.aborted && setGiving(null));
    return () => controller.abort();
  }, [org.id, signedIn]);

  // ?give=1 (a giving QR code / link, or coming back from sign-in) opens
  // the giving form; &fund=<key> preselects a fund. Signed-out visitors give
  // as guests (name + email) when the church allows it; otherwise they sign
  // in first and come back here.
  const [giveFund, setGiveFund] = useState<string | undefined>(undefined);
  const [qrOpen, setQrOpen] = useState(false);
  useEffect(() => {
    if (params.get("give") !== "1" || !giving?.enabled) return;
    const fund = params.get("fund") ?? "";
    if (!signedIn && !giving.allowGuests) {
      navigate("/login?returnTo=" + encodeURIComponent(p("?give=1" + (fund ? "&fund=" + encodeURIComponent(fund) : "") + "#give")), { replace: true });
      return;
    }
    setGiveFund(fund || undefined);
    setGiveHistory(false);
    setGiveOpen(true);
    const next = new URLSearchParams(params);
    next.delete("give");
    next.delete("fund");
    setParams(next, { replace: true });
  }, [params, giving?.enabled, signedIn, setParams]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Sermons + (for viewers who can't read departments) public ministries. */
  useEffect(() => {
    const controller = new AbortController();
    setSermonsLoading(true);
    (profile.mediaKind === "sermons" ? listLatestSermons : listLatestVideos)(org.id, controller.signal)
      .then((items) => !controller.signal.aborted && setSermons(items))
      .catch(() => !controller.signal.aborted && setSermons([]))
      .finally(() => !controller.signal.aborted && setSermonsLoading(false));
    return () => controller.abort();
  }, [org.id, profile.mediaKind]);

  /* The signed-in person's name and photo (header avatar), when a member. */
  const [viewer, setViewer] = useState<{ name?: string | null; avatarUrl?: string | null; profileHref?: string } | null>(null);
  useEffect(() => {
    if (!signedIn || !access.isMember) return setViewer(null);
    const controller = new AbortController();
    membersApi
      .getMyMembership(org.id, controller.signal)
      .then((m) =>
        !controller.signal.aborted &&
        setViewer(m ? { name: m.profile?.displayName ?? null, avatarUrl: m.profile?.avatarUrl ?? null, profileHref: `/organizations/${encodeURIComponent(org.id)}/members/${encodeURIComponent(m.id)}` } : null),
      )
      .catch(() => !controller.signal.aborted && setViewer(null));
    return () => controller.abort();
  }, [org.id, signedIn, access.isMember]);

  const [aboutOpen, setAboutOpen] = useState(false);
  const [aboutEditor, setAboutEditor] = useState(false);
  const [giveHistory, setGiveHistory] = useState(false);

  useEffect(() => {
    if (departments.length > 0) return;
    const controller = new AbortController();
    listPublicMinistries(org.id, controller.signal)
      .then((items) => !controller.signal.aborted && setPublicMinistries(items))
      .catch(() => !controller.signal.aborted && setPublicMinistries([]));
    return () => controller.abort();
  }, [org.id, departments.length]);

  /* ------------------------------------------------------------ derived */

  const p = (s = "") => `/organizations/${encodeURIComponent(org.id)}${s}`;
  // Fockis Connect visitor button (server says whether it is on and where it goes).
  const connect = useConnectButton(org.id);
  const portal = `/organization/me?organizationId=${encodeURIComponent(org.id)}`;
  const signIn = "/login?returnTo=" + encodeURIComponent(p());
  const [brand1, brand2] = brandLines(org.name);

  const branches = org.branches ?? [];
  const main = branches.find((b) => b.isMainLocation) ?? branches[0];
  const address = main?.address ? [main.address.line1, main.address.line2, main.address.city, main.address.state, main.address.country].filter(Boolean).join(", ") : "";
  const cityLine = main?.address ? [main.address.city, main.address.country].filter(Boolean).join(", ") : "";
  const phone = main?.contact?.phone || org.contact?.phone || "";
  const email = main?.contact?.email || org.contact?.email || "";
  const website = safeUrl(org.website || org.contact?.website);
  const directions = address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : null;
  // Visit Us: churches with several public locations let visitors pick one.
  const visitBranches = main ? [main, ...branches.filter((b) => b !== main)] : branches;
  const [branchIdx, setBranchIdx] = useState(0);
  const visitBranch = visitBranches[branchIdx] ?? main;
  const visitAddress = visitBranch?.address ? [visitBranch.address.line1, visitBranch.address.line2, visitBranch.address.city, visitBranch.address.state, visitBranch.address.country].filter(Boolean).join(", ") : "";
  const visitDirections = visitAddress ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(visitAddress)}` : null;
  const socials = Object.entries(org.contact?.socialLinks ?? {})
    .map(([k, v]) => [k, safeUrl(v)] as const)
    .filter((e): e is readonly [string, string] => Boolean(e[1]));

  const banner = mediaUrl(org.bannerUrl);
  const savedBg = heroFromBranding(branding.publishedFor(HERO_KEY));
  const coverBg = heroFromCover(banner, org.bannerMediaType === "video");
  const heroBg = (previewing && pendingBg) || savedBg || coverBg;

  async function savePending() {
    if (!pendingBg) return;
    setBgBusy(true);
    try {
      await saveHeroBackground(org.id, pendingBg);
      setPendingBg(null);
      setPreviewing(false);
      setBgNotice({ tone: "ok", text: "Background saved. It's now live on your website." });
    } catch (err) {
      setBgNotice({ tone: "error", text: err instanceof Error && err.message ? err.message : "The background could not be saved." });
    } finally {
      setBgBusy(false);
    }
  }

  async function removeSaved() {
    if (!window.confirm(coverBg ? "Remove the custom background? Your cover photo will show instead." : "Remove the background photo?")) return;
    setBgBusy(true);
    try {
      await removeHeroBackground(org.id);
      setBgNotice({ tone: "ok", text: "Background removed." });
    } catch (err) {
      setBgNotice({ tone: "error", text: err instanceof Error && err.message ? err.message : "The background could not be removed." });
    } finally {
      setBgBusy(false);
    }
  }
  const tagline = org.tagline || org.description?.split(/(?<=[.!?])\s/)[0] || "";
  const heroQuote = org.mission?.trim() || "";

  const schedule = useMemo(() => {
    const ordered = main ? [main, ...branches.filter((b) => b !== main)] : branches;
    return ordered.flatMap((b) => (b.serviceTimes ?? []).filter(Boolean)).slice(0, 5).map(splitServiceTime);
  }, [branches, main]);

  const ministries = useMemo(
    () =>
      (departments.length > 0
        ? departments.map((d) => ({ id: d.id, name: d.name, photoUrl: d.photoUrl ?? null }))
        : publicMinistries.map((d) => ({ id: d.id, name: d.name, photoUrl: d.photoUrl ?? null }))
      ).slice(0, 6),
    [departments, publicMinistries],
  );

  const upcoming = events.slice(0, 3);
  const [featured, ...moreSermons] = sermons;

  // Opens the "Contact Our Church" form below with "Prayer request" selected.
  const prayerHref = `#contact-${profile.request.type}`;
  const year = new Date().getFullYear();



  const givingOn = Boolean(giving?.enabled);
  /** Opens the giving form (signed-out visitors sign in first unless the church accepts guest gifts). */
  const openGive = () =>
    signedIn || giving?.allowGuests ? (setGiveHistory(false), setGiveOpen(true)) : navigate("/login?returnTo=" + encodeURIComponent(p("?give=1")));

  const quick: { icon: LucideIcon; title: string; text: string; href: string; route?: boolean; onClick?: () => void }[] = [
    { icon: PlayCircle, title: profile.contentQuick.title, text: profile.contentQuick.text, href: "#sermons" },
    ...(showEvents ? [{ icon: CalendarDays, title: "Events", text: "Upcoming Events", href: "#events" }] : []),
    { icon: UsersRound, title: profile.departments, text: "Get Involved", href: "#ministries" },
    ...(givingOn ? [{ icon: HandHeart, title: profile.give.nav, text: profile.give.quickText, href: "#give", onClick: openGive }] : []),
    { icon: profile.isFaith ? HeartHandshake : MessageSquareText, title: profile.request.quickTitle, text: profile.request.quickText, href: `#contact-${profile.request.type}` },
    access.isMember || !signedIn
      ? { icon: IdCard, title: profile.isChurch ? "My Church" : "My Portal", text: "Member Portal", href: signedIn ? portal : signIn, route: true }
      : { icon: UserPlus, title: profile.joinTitle, text: access.isPending ? "Request sent" : joinOpen ? "Become a Member" : "Not accepting requests", href: p("/join"), route: true },
  ];

  const adminHint = (text: string) => (access.isAdmin ? <small className="cw-hint">{text}</small> : null);

  const aboutImage = mediaUrl(branding.publishedFor(ABOUT_KEY)?.bannerDesktop?.url ?? null) ?? (banner && org.bannerMediaType !== "video" ? banner : null);
  const description = (org.description ?? "").trim();
  const aboutShort = description.length > 420 ? description.slice(0, 400).replace(/\s+\S*$/, "") + "…" : description;
  const leaders = (org.leadership ?? []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const hasMore = description.length > aboutShort.length || leaders.length > 0;
  const contactImage = banner && org.bannerMediaType !== "video" ? banner : null;

  /* Search engines and link previews (public data only).
     The official address is the public name (fockis.com/o/<handle>). */
  const publicHandle = (org as { handle?: string | null }).handle;
  const canonicalPath = publicHandle ? `${publicSiteOrigin()}${publicPath(publicHandle)}` : p();
  usePublicSeo({
    title: tagline ? `${org.name} — ${tagline}` : org.name,
    description: description || tagline || `${org.name} on Fockis Organizations.`,
    canonicalPath,
    image: banner && org.bannerMediaType !== "video" ? banner : mediaUrl(org.logoUrl),
    index: (org as { isDiscoverable?: boolean }).isDiscoverable !== false,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": profile.schemaType,
      name: org.name,
      url: new URL(canonicalPath, window.location.origin).toString(),
      ...(description ? { description: description.slice(0, 500) } : {}),
      ...(mediaUrl(org.logoUrl) ? { logo: new URL(mediaUrl(org.logoUrl) as string, window.location.origin).toString() } : {}),
      ...(phone ? { telephone: phone } : {}),
      ...(email ? { email } : {}),
      ...(showLocations && main?.address
        ? {
            address: {
              "@type": "PostalAddress",
              ...(main.address.line1 ? { streetAddress: [main.address.line1, main.address.line2].filter(Boolean).join(", ") } : {}),
              ...(main.address.city ? { addressLocality: main.address.city } : {}),
              ...(main.address.state ? { addressRegion: main.address.state } : {}),
              ...(main.address.country ? { addressCountry: main.address.country } : {}),
            },
          }
        : {}),
      ...(socials.length ? { sameAs: socials.map(([, href]) => href) } : {}),
    },
  });


  /* Services & Schedules: published services, opening status and hours (one request, refreshed every minute). */
  const scheduleState = usePublicSchedule(org.id);

  /* ------------------------------------------------------------- render */

  return (
    <ScheduleContextProvider state={scheduleState} organizationId={org.id}>
    <div className="cw" id="top" style={themeVars as React.CSSProperties} data-theme={theme.id}>
      <ChurchSiteHeader
        org={org}
        signedIn={signedIn}
        active="home"
        onHomePage
        ministries={ministries}
        showNotificationDot={announcements.length > 0}
        labels={{ departments: profile.departments, content: profile.contentNav, give: givingOn ? profile.give.nav : null, events: showEvents }}
        viewer={viewer}
      />

      {access.isAdmin && (
        <div className="cw-adminbar">
          <span>
            You're viewing your public {profile.isChurch ? "church " : ""}website. Theme: <b>{theme.name}</b>
          </span>
          <span className="cw-adminbar__tools">
            {branding.canEdit && (
              <>
                <button type="button" className="cw-btn cw-btn--light cw-btn--sm" onClick={() => setBgDialog({ picker: false })} disabled={bgBusy}>
                  <ImageIcon aria-hidden="true" /> Change Background
                </button>
                <button type="button" className="cw-btn cw-btn--light cw-btn--sm" onClick={() => setBgDialog({ picker: true })} disabled={bgBusy}>
                  <Upload aria-hidden="true" /> Upload Photo
                </button>
                <button
                  type="button"
                  className="cw-btn cw-btn--light cw-btn--sm"
                  onClick={() => setPreviewing((v) => !v)}
                  disabled={!pendingBg || bgBusy}
                  title={pendingBg ? "Show your unsaved background on the page" : "Change the background first to preview it"}
                >
                  <Eye aria-hidden="true" /> {previewing ? "Stop preview" : "Preview"}
                </button>
                <button type="button" className="cw-btn cw-btn--light cw-btn--sm" onClick={() => void removeSaved()} disabled={!savedBg || bgBusy} title={savedBg ? "Remove the custom background" : "No custom background is saved"}>
                  <Trash2 aria-hidden="true" /> Remove Background
                </button>
              </>
            )}
            {adminTools}
            {givingOn && (
              <button type="button" className="cw-btn cw-btn--light cw-btn--sm" onClick={() => setQrOpen(true)}>
                <QrCode aria-hidden="true" /> Giving QR
              </button>
            )}
            {(giving?.canManage || access.isAdmin) && (
              <Link to={p("/admin/giving")} className="cw-btn cw-btn--light cw-btn--sm">
                <HandCoins aria-hidden="true" /> {givingOn ? "Manage giving" : "Turn on giving"}
              </Link>
            )}
            <Link to={p("/admin")} className="cw-btn cw-btn--light cw-btn--sm">
              <LayoutDashboard aria-hidden="true" /> Admin
            </Link>
            <Link to={p("/admin/settings")} className="cw-btn cw-btn--light cw-btn--sm">
              <Settings aria-hidden="true" /> Edit details
            </Link>
          </span>
        </div>
      )}
      {notice && <div className="cw-notice">{notice}</div>}
      {bgNotice && (
        <div className={"cw-notice cw-notice--" + bgNotice.tone} role="status">
          {bgNotice.text}
        </div>
      )}
      {previewing && pendingBg && (
        <div className="cw-previewbar" role="status">
          <span>
            <Eye aria-hidden="true" /> Previewing your new background — <b>not saved yet</b>. Visitors still see the current one.
          </span>
          <span className="cw-previewbar__actions">
            <button type="button" className="cw-btn cw-btn--light cw-btn--sm" onClick={() => setBgDialog({ picker: false })} disabled={bgBusy}>
              Keep editing
            </button>
            <button
              type="button"
              className="cw-btn cw-btn--light cw-btn--sm"
              onClick={() => {
                setPendingBg(null);
                setPreviewing(false);
              }}
              disabled={bgBusy}
            >
              Discard
            </button>
            <button type="button" className="cw-btn cw-btn--primary cw-btn--sm" onClick={() => void savePending()} disabled={bgBusy}>
              {bgBusy ? <Loader2 className="cw-spin" aria-hidden="true" /> : null} Save
            </button>
          </span>
        </div>
      )}

      {/* -------------------------------------------------- hero */}
      <section className={"cw-hero cwh-hero" + (heroBg ? "" : " cw-hero--plain")} aria-label="Welcome">
        <HeroBackdrop bg={heroBg} />
        {branding.canEdit && (
          <button type="button" className="cw-hero__editbg" onClick={() => setBgDialog({ picker: false })} disabled={bgBusy}>
            <ImageIcon aria-hidden="true" /> Change Background
          </button>
        )}
        <div className="cwh-hero__inner">
          <div className="cwh-hero__text">
            <span className="cwh-hero__eyebrow">Welcome to</span>
            <h1>{org.name}</h1>
            {tagline && <p className="cwh-hero__tagline">{tagline}</p>}
            <PublicOrganizationOpeningStatus className="cwh-hero__status" compact />
            {heroQuote && <p className="cwh-hero__quote">“{heroQuote}”</p>}
            <div className="cwh-hero__actions">
              {connect?.enabled && connect.showButton && (
                <PublicVisitorButton organizationId={org.id} button={{ ...connect, position: "hero" }} placement="hero" className="cw-btn cw-btn--primary" />
              )}
              {live && (
                <Link to={p("/live")} className="cw-btn cw-btn--white">
                  <PlayCircle aria-hidden="true" /> {profile.liveButton}
                </Link>
              )}
              {profile.visitButton && (
                <Link to={p("/visit")} className="cw-btn cw-btn--white">
                  <CalendarDays aria-hidden="true" /> {profile.visitButton}
                </Link>
              )}
              <a href="#contact" className="cw-btn cw-btn--white">
                <Mail aria-hidden="true" /> Contact Us
              </a>
              {signedIn && !access.isMember && (
                <button type="button" className={"cw-btn cw-btn--white" + (follow?.following ? " is-on" : "")} onClick={onToggleFollow} disabled={followBusy} aria-pressed={Boolean(follow?.following)}>
                  {followBusy ? <Loader2 className="cw-spin" aria-hidden="true" /> : follow?.following ? <BellRing aria-hidden="true" /> : <Bell aria-hidden="true" />}
                  {follow?.following ? "Following" : "Follow"}
                </button>
              )}
            </div>
          </div>
          <HeroNextServiceCard
            title={profile.scheduleTitle}
            className="cwh-hero__card"
            fallback={
              schedule.length > 0 ? (
                <aside className="fss-nextcard cwh-hero__card" id="schedule" aria-labelledby="cw-schedule-title">
                  <h2 id="cw-schedule-title">
                    <CalendarDays aria-hidden="true" /> {profile.scheduleTitle}
                  </h2>
                  <ul className="cwh-hero__times">
                    {schedule.slice(0, 3).map((s, i) => (
                      <li key={i}>
                        <strong>{s.title}</strong>
                        {s.when && <small>{s.when}</small>}
                      </li>
                    ))}
                  </ul>
                </aside>
              ) : access.isAdmin ? (
                <aside className="fss-nextcard cwh-hero__card" id="schedule">
                  <h2>
                    <CalendarDays aria-hidden="true" /> {profile.scheduleTitle}
                  </h2>
                  <p className="fss-nextcard__none">Only you see this: publish your services in Admin → Services &amp; Schedules.</p>
                </aside>
              ) : null
            }
          />
        </div>
      </section>

      {/* ------------------------------------------- quick access */}
      <nav className="cwh-quick" aria-label="Quick links">
        {quick.map((q) => {
          const body = (
            <>
              <q.icon aria-hidden="true" />
              <strong>{q.title}</strong>
              <span>{q.text}</span>
            </>
          );
          return q.onClick ? (
            <button key={q.title} type="button" className="cwh-quick__item" onClick={q.onClick}>
              {body}
            </button>
          ) : q.route ? (
            <Link key={q.title} to={q.href} className="cwh-quick__item">
              {body}
            </Link>
          ) : (
            <a key={q.title} href={q.href} className="cwh-quick__item">
              {body}
            </a>
          );
        })}
      </nav>

      <main className="cwh-main">
        {/* ------------------------------- schedule · upcoming events */}
        <div className={"cwh-row" + (showEvents ? "" : " cwh-row--single")}>
          <HomeScheduleCard id="services-schedule" />
          {showEvents && (
            <section className="cw-card cwh-card" id="events" aria-labelledby="cw-events">
              <SectionHead
                icon={CalendarDays}
                title="Upcoming Events"
                id="cw-events"
                action={
                  <Link to={signedIn ? p("/events") : "/events"} className="cw-more">
                    View All Events <ArrowRight aria-hidden="true" />
                  </Link>
                }
              />
              {upcoming.length === 0 ? (
                <p className="cw-empty">
                  No upcoming events right now. Check back soon.
                  {adminHint("Create one in Admin → Events.")}
                </p>
              ) : (
                <ul className="cwh-events">
                  {upcoming.map((e) => {
                    const d = eventDate(e.startDate);
                    return (
                      <li key={e.id}>
                        <Link to={`/events/${encodeURIComponent(e.id)}`} className="cwh-event">
                          <span className="cwh-event__date">
                            <b>{d.day}</b>
                            <small>{d.month}</small>
                          </span>
                          <span className="cwh-event__body">
                            <strong>{e.title}</strong>
                            <small>
                              {d.line}
                              {e.isOnline ? " · Online" : ""}
                            </small>
                          </span>
                          <ChevronRight className="cwh-event__go" aria-hidden="true" />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
        </div>

        {/* ------------------------------------------- live services */}
        <LiveServicesSection organizationId={org.id} title={isChurchType(org.organizationType ? String(org.organizationType) : "") ? "Live Services" : "Livestreams"} />

        {/* ------------------------------------ sermons · ministries */}
        <div className="cwh-row cwh-row--media">
          <section className="cw-card cwh-card" id="sermons" aria-labelledby="cw-sermons">
            <SectionHead
              icon={PlayCircle}
              title={profile.contentTitle}
              id="cw-sermons"
              action={
                signedIn ? (
                  <Link to={p("/media")} className="cw-more">
                    View All {profile.contentNav} <ArrowRight aria-hidden="true" />
                  </Link>
                ) : undefined
              }
            />
            {sermonsLoading ? (
              <div className="cwh-skeleton" aria-busy="true" aria-label={`Loading ${profile.contentNav.toLowerCase()}`}>
                <span />
                <i />
                <i />
              </div>
            ) : !featured ? (
              <p className="cw-empty">
                {profile.contentNav} will appear here once they're published.
                {adminHint(profile.mediaKind === "sermons" ? "Upload a video or audio in Admin → Media with the category “Sermon”." : "Upload a video or audio in Admin → Media and publish it.")}
              </p>
            ) : (
              <div className="cwh-sermon">
                <a href={mediaUrl(featured.fileUrl) ?? "#"} onClick={(e) => (e.preventDefault(), play(featured))} className="cwh-sermon__thumb" aria-label={`Play ${featured.title}`}>
                  {featured.thumbnailUrl ? <img src={mediaUrl(featured.thumbnailUrl) ?? ""} alt="" loading="lazy" /> : <span className="cwh-sermon__ph" aria-hidden="true"><PlayCircle /></span>}
                  <span className="cwh-sermon__play" aria-hidden="true">
                    <PlayCircle />
                  </span>
                  {duration(featured.durationSeconds) && <span className="cwh-sermon__dur">{duration(featured.durationSeconds)}</span>}
                </a>
                <strong>{featured.title}</strong>
                <small>{[featured.speaker, shortDate(featured.publishedAt ?? featured.createdAt)].filter(Boolean).join(" · ")}</small>
                {moreSermons.length > 0 && (
                  <ul className="cwh-sermon__more">
                    {moreSermons.slice(0, 2).map((s) => (
                      <li key={s.id}>
                        <a href={mediaUrl(s.fileUrl) ?? "#"} onClick={(e) => (e.preventDefault(), play(s))}>
                          <PlayCircle aria-hidden="true" /> <span>{s.title}</span>
                          <small>{shortDate(s.publishedAt ?? s.createdAt)}</small>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>

          <section className="cw-card cwh-card" id="ministries" aria-labelledby="cw-min">
            <SectionHead
              icon={UsersRound}
              title={`Our ${profile.departments}`}
              id="cw-min"
              action={
                <Link to={profile.isFaith ? p("/ministries") : p("/departments")} className="cw-more">
                  View All {profile.departments} <ArrowRight aria-hidden="true" />
                </Link>
              }
            />
            {ministries.length === 0 ? (
              <p className="cw-empty">
                {profile.departments} will be listed here soon.
                {adminHint(`Add them in Admin → ${profile.departments}.`)}
              </p>
            ) : (
              <ul className="cwh-ministries">
                {ministries.slice(0, 3).map((m) => {
                  const img = mediaUrl(m.photoUrl);
                  const Icon = ministryIcon(m.name);
                  return (
                    <li key={m.id}>
                      <Link to={p(`/ministries/${encodeURIComponent(m.id)}`)} className="cwh-ministry">
                        <span className="cwh-ministry__img">{img ? <img src={img} alt="" loading="lazy" /> : <Icon aria-hidden="true" />}</span>
                        <strong>{m.name}</strong>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* --------------------------- about · mission & vision · prayer */}
        <div className={"cwh-row3" + (org.mission || org.vision || access.isAdmin ? "" : " cwh-row3--two")}>
          <section className="cw-card cwh-card cwh-about" id="about" aria-labelledby="cw-about">
            <SectionHead icon={Church} title={`About ${org.name}`} id="cw-about" />
            <div className={"cwh-about__body" + (aboutImage ? "" : " cwh-about__body--noimg")}>
              {aboutImage && (
                <span className="cwh-about__img">
                  <img src={aboutImage} alt="" loading="lazy" />
                  {branding.canEdit && (
                    <button type="button" className="cw-about__edit" onClick={() => setAboutEditor(true)} aria-label="Change the About image" title="Change the About image">
                      <Pencil aria-hidden="true" />
                    </button>
                  )}
                </span>
              )}
              <div className="cwh-about__text">
                <p>{aboutOpen ? description : aboutShort || `${org.name} hasn't added a description yet.`}</p>
                {aboutOpen && leaders.length > 0 && (
                  <ul className="cw-leaders" id="leadership" aria-label="Leadership">
                    {leaders.slice(0, 6).map((l) => {
                      const src = mediaUrl(l.user?.avatarUrl);
                      return (
                        <li key={l.id}>
                          <span className="cw-leaders__avatar">{src ? <img src={src} alt="" /> : (l.user?.displayName ?? "?").slice(0, 1)}</span>
                          <span>
                            <strong>{l.user?.displayName}</strong>
                            <small>{l.title || String(l.role).replace(/_/g, " ")}</small>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {hasMore && (
                  <button type="button" className="cw-btn cw-btn--outline cw-btn--sm" onClick={() => setAboutOpen((v) => !v)} aria-expanded={aboutOpen}>
                    {aboutOpen ? "Show less" : "Learn More"} <ArrowRight aria-hidden="true" />
                  </button>
                )}
                {!aboutImage && branding.canEdit && (
                  <button type="button" className="cw-btn cw-btn--outline cw-btn--sm" onClick={() => setAboutEditor(true)}>
                    <ImageIcon aria-hidden="true" /> Add an About image
                  </button>
                )}
                {!description && adminHint("Add your description in Admin → Profile & Locations → About.")}
              </div>
            </div>
          </section>

          {(org.mission || org.vision || access.isAdmin) && (
            <section className="cw-card cwh-card cwh-mv" id="mission" aria-labelledby="cw-mv">
              <SectionHead icon={Target} title="Our Mission & Vision" id="cw-mv" />
              {org.mission && (
                <div className="cwh-mv__item">
                  <UsersRound aria-hidden="true" />
                  <div>
                    <h3>Our Mission</h3>
                    <p>{org.mission}</p>
                  </div>
                </div>
              )}
              {org.vision && (
                <div className="cwh-mv__item">
                  <EyeIcon aria-hidden="true" />
                  <div>
                    <h3>Our Vision</h3>
                    <p>{org.vision}</p>
                  </div>
                </div>
              )}
              {!org.mission && !org.vision && adminHint("Only you see this card: add your mission and vision in Admin → Profile & Locations → About.")}
            </section>
          )}

          <section className="cw-card cwh-card cwh-prayer" id="prayer" aria-labelledby="cw-prayer">
            <SectionHead icon={profile.isFaith ? HeartHandshake : MessageSquareText} title={profile.request.title} id="cw-prayer" />
            <p>{profile.request.text}</p>
            <a href={prayerHref} className="cw-btn cw-btn--outline">
              {profile.request.button} <ArrowRight aria-hidden="true" />
            </a>
            {profile.isFaith && <PrayingHands className="cwh-prayer__art" />}
          </section>
        </div>

        {/* ------------------------------------------------- visit us */}
        {showLocations && (
          <section className="cw-card cwh-visit" id="visit" aria-labelledby="cw-visit">
            <h2 id="cw-visit">
              <MapPin aria-hidden="true" /> Visit Us
            </h2>
            <PublicOrganizationOpeningStatus compact showLocation={false} />
            <span className="cwh-visit__sep" aria-hidden="true" />
            <div className="cwh-visit__loc">
              <MapPin aria-hidden="true" />
              <span>
                {branches.length > 1 ? (
                  <select className="cwh-visit__select" aria-label="Location" value={branchIdx} onChange={(e) => setBranchIdx(Number(e.target.value))}>
                    {visitBranches.map((b, i) => (
                      <option key={b.id ?? i} value={i}>
                        {b.isMainLocation ? `${b.name || "Main Location"} (main)` : b.name || `Location ${i + 1}`}
                      </option>
                    ))}
                  </select>
                ) : (
                  <strong>{main?.name && branches.length > 1 ? main.name : "Main Location"}</strong>
                )}
                <small>{visitAddress || "Address coming soon"}</small>
              </span>
            </div>
            <PublicTemporaryClosureNotice />
            {visitDirections && (
              <a href={visitDirections} target="_blank" rel="noreferrer" className="cw-btn cw-btn--outline cwh-visit__dir">
                <MapIcon aria-hidden="true" /> Get Directions
              </a>
            )}
          </section>
        )}

        {/* ------------------------------------------------- contact */}
        <ContactChurchSection
          organizationId={org.id}
          organizationName={org.name}
          signedIn={signedIn}
          title={profile.contactTitle}
          intro={profile.contactText}
          types={profile.requestTypes}
          phone={phone || undefined}
          email={email || undefined}
          location={showLocations ? address || cityLine || undefined : cityLine || undefined}
          socials={socials.length ? <SocialIcons links={socials} className="cw-socials cw-socials--light" /> : undefined}
          imageUrl={contactImage}
          planVisitHref={profile.visitButton ? p("/visit") : null}
        />
      </main>

      {/* --------------------------------------------------- footer */}
      <footer className="cw-footer cwh-footer">
        <div className="cw-footer__inner cwh-footer__inner">
          <div className="cw-footer__brand">
            <span className="cw-brand cw-brand--footer">
              <ChurchLogo logoUrl={org.logoUrl} className="cw-brand__logo" />
              <span className="cw-brand__text">
                <b>{brand1}</b>
                {brand2 && <span>{brand2}</span>}
              </span>
            </span>
            {tagline && <p>{tagline}</p>}
          </div>

          <div>
            <h3>Quick Links</h3>
            <a href="#top">Home</a>
            <a href="#about">About Us</a>
            {showEvents && <a href="#events">Events</a>}
            {givingOn && (
              <button type="button" className="cwh-footer__link" onClick={openGive}>
                {profile.give.nav}
              </button>
            )}
            <a href="#contact">Contact</a>
          </div>

          {ministries.length > 0 && (
            <div>
              <h3>{profile.departments}</h3>
              {ministries.slice(0, 4).map((m) => (
                <Link key={m.id} to={p(`/ministries/${encodeURIComponent(m.id)}`)}>
                  {m.name}
                </Link>
              ))}
            </div>
          )}

          <div>
            <h3>Resources</h3>
            <a href="#sermons">{profile.contentNav}</a>
            {signedIn && <Link to={p("/media")}>Media</Link>}
            <a href={prayerHref}>{profile.request.quickTitle}</a>
            {profile.visitButton && <Link to={p("/visit")}>{profile.visitButton}</Link>}
          </div>

          <div className="cw-footer__contact">
            <h3>Contact</h3>
            {showLocations && address && (
              <a href={directions ?? "#visit"} target="_blank" rel="noreferrer">
                <MapPin aria-hidden="true" /> {address}
              </a>
            )}
            {phone && (
              <a href={`tel:${phone}`}>
                <Phone aria-hidden="true" /> {phone}
              </a>
            )}
            {email && (
              <a href={`mailto:${email}`}>
                <Mail aria-hidden="true" /> {email}
              </a>
            )}
            {website && (
              <a href={website} target="_blank" rel="noreferrer">
                <Church aria-hidden="true" /> {website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
              </a>
            )}
            {socials.length > 0 && <SocialIcons links={socials} className="cw-socials cwh-footer__social" />}
          </div>
        </div>

        <div className="cw-footer__bottom">
          <span>
            © {year} {org.name}. All rights reserved.
          </span>
          <Link to="/privacy">Privacy Policy</Link>
          <Link to="/terms">Terms of Use</Link>
          <Link to="/organizations" className="cw-footer__powered">
            Powered by <FockisFMark size={14} /> Fockis Organizations
          </Link>
        </div>
      </footer>
      {playing && <MediaPlayerDialog media={playing} onClose={() => setPlaying(null)} />}
      {bgDialog && (
        <HeroBackgroundDialog
          organizationId={org.id}
          churchName={org.name}
          initial={pendingBg ?? savedBg ?? (coverBg && !coverBg.video ? coverBg : null)}
          saved={Boolean(savedBg)}
          hasCover={Boolean(coverBg)}
          startWithPicker={bgDialog.picker}
          onClose={() => setBgDialog(null)}
          onPreview={(bg) => {
            setPendingBg(bg);
            setPreviewing(true);
            setBgDialog(null);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          onSaved={(text) => {
            setPendingBg(null);
            setPreviewing(false);
            setBgDialog(null);
            setBgNotice({ tone: "ok", text });
          }}
          onRemoved={(text) => {
            setPendingBg(null);
            setPreviewing(false);
            setBgDialog(null);
            setBgNotice({ tone: "ok", text });
          }}
        />
      )}
      {qrOpen && givingOn && <GivingQrDialog organizationId={org.id} organizationName={org.name} onClose={() => setQrOpen(false)} />}
      {giveOpen && giving?.enabled && <GiveDialog organizationId={org.id} info={giving} initialHistory={giveHistory} initialFund={giveFund} signedIn={signedIn} signInHref={"/login?returnTo=" + encodeURIComponent(p("?give=1" + (giveFund ? "&fund=" + encodeURIComponent(giveFund) : "") + "#give"))} onClose={() => (setGiveOpen(false), setGiveFund(undefined))} />}
      {aboutEditor && <PageBrandingEditor organizationId={org.id} pageKey={ABOUT_KEY} pageLabel="About section image" icon={Church} initialTab="banner" onClose={() => setAboutEditor(false)} />}
    </div>
    </ScheduleContextProvider>
  );
}
