/**
 * MyInvitationsPage — /organizations/:organizationId/my-invitations[/:tab]
 *
 * The member portal's My Invitations, in the existing member shell. Tabs (in
 * step with the sidebar sub-menu): overview, invite, guests, campaigns,
 * achievements, history, plus rewards. Everything shown is the signed-in
 * member's own data from the shared Invitations & Recognition backend.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, NavLink, useNavigate, useParams } from "react-router-dom";
import { Award, ChevronRight, ExternalLink, Gift, History, LayoutGrid, Megaphone, Plus, Settings2, Trophy, UserPlus, Users } from "lucide-react";

import { ChurchAuthError, ChurchForbiddenError } from "../api/organizationApi";
import { getOrganization } from "../api/organizationsApi";
import { membersApi, type MyMembershipResponse } from "../api/membersApi";
import type { Organization } from "../types/organization.types";
import OrgAppShell from "../ui/OrgAppShell";
import { Alert, EmptyState, Skeleton, errorMessage } from "../ui/orgUi";
import { invitationsApi, type Achievement, type MemberCampaign, type MemberLeaderboard, type MemberOptions, type MemberStats, type MemberSummary, type Milestone } from "./invitationsApi";
import InviteSomeone from "./member/InviteSomeone";
import { AchievementTile, CampaignBanner, GuestRows, LinkPanel, NextMilestonePanel, RankingPanel, StatCards } from "./member/memberParts";
import { AchievementsPage, CampaignsPage, GuestsPage, HistoryPage, RewardsPage } from "./member/memberPages";
import "../styles/OrganizationMemberScreens.scss";
import "../styles/MemberManagement.scss";
import "../connect/connect.scss";
import "../admin/invitations/invitations.scss";
import "./invite.scss";

export const MEMBER_TABS = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "invite", label: "Invite Someone", icon: UserPlus },
  { id: "guests", label: "My Invited Guests", icon: Users },
  { id: "campaigns", label: "Active Campaigns", icon: Megaphone },
  { id: "achievements", label: "My Achievements", icon: Award },
  { id: "history", label: "Invitation History", icon: History },
] as const;
type Tab = (typeof MEMBER_TABS)[number]["id"] | "rewards";

export default function MyInvitationsPage(): React.JSX.Element {
  const { organizationId = "", tab: tabParam } = useParams<{ organizationId: string; tab?: string }>();
  const navigate = useNavigate();
  const tab: Tab = ([...MEMBER_TABS.map((t) => t.id), "rewards"] as string[]).includes(tabParam ?? "") ? (tabParam as Tab) : "overview";
  const p = (s = "") => `/organizations/${encodeURIComponent(organizationId)}/my-invitations${s}`;
  const [org, setOrg] = useState<Organization | null>(null);
  const [me, setMe] = useState<MyMembershipResponse | null>(null);
  const [summary, setSummary] = useState<MemberSummary | null>(null);
  const [campaigns, setCampaigns] = useState<{ items: MemberCampaign[]; leaderboardVisible: boolean } | null>(null);
  const [achievements, setAchievements] = useState<{ items: Achievement[]; nextMilestone: Milestone | null; publicRecognition: boolean } | null>(null);
  const [error, setError] = useState<{ text: string; kind: "auth" | "forbidden" | "other" } | null>(null);
  const [reload, setReload] = useState(0);
  const [inviteCampaign, setInviteCampaign] = useState<string | undefined>();
  const refresh = useCallback(() => setReload((n) => n + 1), []);

  useEffect(() => {
    getOrganization(organizationId).then(setOrg).catch(() => undefined);
    membersApi.getMyMembership(organizationId).then((m) => setMe(m ?? null)).catch(() => undefined);
  }, [organizationId]);

  useEffect(() => {
    const c = new AbortController();
    invitationsApi
      .memberSummary(organizationId, c.signal)
      .then((s) => {
        if (c.signal.aborted) return;
        setSummary(s);
        if (!s.enabled) return;
        invitationsApi.memberCampaigns(organizationId, c.signal).then((x) => !c.signal.aborted && setCampaigns(x)).catch(() => !c.signal.aborted && setCampaigns({ items: [], leaderboardVisible: false }));
        invitationsApi.memberAchievements(organizationId, c.signal).then((x) => !c.signal.aborted && setAchievements(x)).catch(() => !c.signal.aborted && setAchievements({ items: [], nextMilestone: null, publicRecognition: false }));
      })
      .catch((err) => {
        if (c.signal.aborted) return;
        if (err instanceof ChurchAuthError) {
          navigate("/login?returnTo=" + encodeURIComponent(p(tab === "overview" ? "" : `/${tab}`)), { replace: true });
          return;
        }
        setError({ text: errorMessage(err, "My Invitations could not be loaded."), kind: err instanceof ChurchForbiddenError ? "forbidden" : "other" });
      });
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, reload]);

  const invite = (campaignId?: string) => {
    setInviteCampaign(campaignId);
    navigate(p("/invite"));
  };
  const orgBrand = { name: org?.name ?? summary?.organization.name ?? "", logoUrl: org?.logoUrl ?? summary?.organization.logoUrl ?? null };
  const shellOrg = org ? { id: organizationId, name: org.name, organizationType: org.organizationType ?? null, logoUrl: org.logoUrl } : null;
  const campaignNames = (campaigns?.items ?? []).map((c) => ({ id: c.id, name: c.name }));

  return (
    <OrgAppShell variant="member" organization={shellOrg} viewer={me ? { name: me.profile?.displayName ?? "", avatarUrl: me.profile?.avatarUrl, memberId: me.id, isAdmin: Boolean(me.isOwner || me.isAdmin) } : undefined}>
      <div className="fmi fir">
        <header className="fir-hero fmi-hero">
          <div className="fmi-hero__title">
            {orgBrand.logoUrl ? <img src={orgBrand.logoUrl} alt="" className="fmi-hero__logo" /> : <Megaphone aria-hidden="true" className="fmi-hero__icon" />}
            <div>
              <span className="fir-hero__eyebrow">{orgBrand.name || "My invitations"}</span>
              <h1>My Invitations</h1>
              <p>Invite people, build connections and make a difference in our community.</p>
            </div>
          </div>
          <div className="fir-wrap">
            <Link to={`/organizations/${encodeURIComponent(organizationId)}`} className="fir-btn fir-btn--ghost-light">
              <ExternalLink aria-hidden="true" /> View Public Page
            </Link>
            {summary?.enabled && summary.memberLinksEnabled && (
              <button type="button" className="fir-btn fir-btn--gold" onClick={() => invite()}>
                <Plus aria-hidden="true" /> Invite Someone
              </button>
            )}
          </div>
        </header>

        {error ? (
          error.kind === "forbidden" ? (
            <EmptyState icon={Users} title="For active members" text={error.text}>
              <Link to={`/organizations/${encodeURIComponent(organizationId)}`} className="fo-btn fo-btn--secondary">
                Back to the organization
              </Link>
            </EmptyState>
          ) : (
            <Alert>
              {error.text}{" "}
              <button type="button" className="fir-linkbtn" onClick={() => (setError(null), refresh())}>
                Try again
              </button>
            </Alert>
          )
        ) : !summary ? (
          <Skeleton height={420} />
        ) : !summary.enabled ? (
          <EmptyState icon={Megaphone} title="Invitations are not available" text="This organization has not turned on invitations." />
        ) : (
          <>
            <nav className="fir-tabs" aria-label="My Invitations sections">
              {MEMBER_TABS.map((t) => (
                <NavLink key={t.id} to={t.id === "overview" ? p() : p(`/${t.id}`)} end className={() => "fir-tab" + (tab === t.id ? " is-on" : "")} aria-current={tab === t.id ? "page" : undefined}>
                  <t.icon aria-hidden="true" /> {t.label}
                </NavLink>
              ))}
            </nav>

            {tab === "overview" && (
              <Overview
                organizationId={organizationId}
                summary={summary}
                campaigns={campaigns}
                achievements={achievements}
                orgBrand={orgBrand}
                p={p}
                onInvite={invite}
                onChanged={refresh}
              />
            )}
            {tab === "invite" && <InviteSomeone organizationId={organizationId} organization={orgBrand} presetCampaignId={inviteCampaign} onCreated={refresh} />}
            {tab === "guests" && <GuestsPage organizationId={organizationId} campaigns={campaignNames} onInvite={() => invite()} />}
            {tab === "campaigns" &&
              (summary.campaignsEnabled ? (
                <CampaignsPage organizationId={organizationId} items={campaigns?.items ?? null} leaderboardVisible={Boolean(campaigns?.leaderboardVisible)} onInvite={invite} onChanged={refresh} />
              ) : (
                <EmptyState icon={Megaphone} title="No campaigns" text="This organization doesn't run invitation campaigns." />
              ))}
            {tab === "achievements" && (
              <>
                <AchievementsPage organizationId={organizationId} data={achievements} onInvite={() => invite()} onChanged={refresh} />
                {summary.rewardsEnabled && (
                  <Link to={p("/rewards")} className="fir-more">
                    <Gift aria-hidden="true" /> My rewards <ChevronRight aria-hidden="true" />
                  </Link>
                )}
              </>
            )}
            {tab === "rewards" && <RewardsPage organizationId={organizationId} />}
            {tab === "history" && <HistoryPage organizationId={organizationId} campaigns={campaignNames} onInvite={() => invite()} />}
          </>
        )}
      </div>
    </OrgAppShell>
  );
}

/* ================================================================ overview */

function Overview({
  organizationId,
  summary,
  campaigns,
  achievements,
  orgBrand,
  p,
  onInvite,
  onChanged,
}: {
  organizationId: string;
  summary: MemberSummary;
  campaigns: { items: MemberCampaign[]; leaderboardVisible: boolean } | null;
  achievements: { items: Achievement[]; nextMilestone: Milestone | null; publicRecognition: boolean } | null;
  orgBrand: { name: string; logoUrl: string | null };
  p: (s?: string) => string;
  onInvite: (campaignId?: string) => void;
  onChanged: () => void;
}) {
  const thisYear = new Date().getFullYear();
  const [period, setPeriod] = useState("month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [campaignId, setCampaignId] = useState("");
  const [eventId, setEventId] = useState("");
  const [service, setService] = useState("");
  const [opts, setOpts] = useState<MemberOptions | null>(null);
  const [stats, setStats] = useState<MemberStats | null>(null);
  const [statsError, setStatsError] = useState("");
  const [board, setBoard] = useState<MemberLeaderboard | null | undefined>(undefined);
  const [linkError, setLinkError] = useState("");
  const [prefs, setPrefs] = useState(summary.prefs);

  const running = (campaigns?.items ?? []).filter((c) => ["active", "scheduled", "paused"].includes(c.status));
  const banner = campaigns === null ? undefined : (running.find((c) => c.participating && c.status === "active") ?? running.find((c) => c.status === "active") ?? running[0] ?? null);
  const general = (summary.links ?? []).find((l) => !l.campaign && l.target.type === "visitor_form") ?? null;

  useEffect(() => {
    const c = new AbortController();
    invitationsApi.memberOptions(organizationId, c.signal).then((o) => !c.signal.aborted && setOpts(o)).catch(() => undefined);
    return () => c.abort();
  }, [organizationId]);

  const query = useMemo(() => {
    const q: Record<string, string | undefined> = { campaignId: campaignId || undefined, eventId: eventId || undefined, service: service || undefined };
    if (/^\d{4}$/.test(period)) q.year = period;
    else q.period = period;
    if (period === "custom") Object.assign(q, { from: from || undefined, to: to || undefined });
    return q;
  }, [period, from, to, campaignId, eventId, service]);
  const key = JSON.stringify(query);

  useEffect(() => {
    if (period === "custom" && (!from || !to)) return;
    const c = new AbortController();
    setStatsError("");
    invitationsApi
      .memberStats(organizationId, query, c.signal)
      .then((s) => !c.signal.aborted && setStats(s))
      .catch((e) => !c.signal.aborted && setStatsError(errorMessage(e, "Your statistics could not be loaded.")));
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, key]);

  useEffect(() => {
    if (!campaigns) return;
    const target = banner && banner.participating && campaigns.leaderboardVisible ? banner : null;
    if (!target) {
      setBoard(null);
      return;
    }
    const c = new AbortController();
    invitationsApi
      .memberLeaderboard(organizationId, target.id, c.signal)
      .then((b) => !c.signal.aborted && setBoard(b))
      .catch(() => !c.signal.aborted && setBoard(null));
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, campaigns, banner?.id]);

  async function createLink() {
    setLinkError("");
    try {
      await invitationsApi.myLink(organizationId, {});
      onChanged();
    } catch (e) {
      setLinkError(errorMessage(e, "Your link could not be created."));
    }
  }

  async function savePrefs(body: { hideName?: boolean; notify?: boolean; notifyCampaigns?: boolean }) {
    try {
      setPrefs(await invitationsApi.memberPrefs(organizationId, body));
    } catch {
      /* keep previous */
    }
  }

  const visitPurpose = opts?.purposes.find((x) => x.key === "visit") ?? opts?.purposes[0];
  const earned = (achievements?.items ?? []).filter((a) => a.status !== "locked").slice(0, 3);
  const showList = earned.length ? earned : (achievements?.items ?? []).slice(0, 3);
  const services = Array.from(new Set((opts?.branches ?? []).flatMap((b) => b.services)));

  return (
    <>
      <div className="fir-filters" role="group" aria-label="Statistics period">
        <select value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Period">
          <option value="month">This month</option>
          <option value="year">This year</option>
          {Array.from({ length: 4 }, (_, i) => String(thisYear - 1 - i)).map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
          <option value="all">All time</option>
          <option value="custom">Custom dates…</option>
        </select>
        {period === "custom" && (
          <>
            <label className="fmm-date">
              <span>From</span>
              <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="fmm-date">
              <span>to</span>
              <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
            </label>
          </>
        )}
        {(campaigns?.items ?? []).length > 0 && (
          <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)} aria-label="Campaign">
            <option value="">All campaigns</option>
            {campaigns!.items.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
        {(opts?.events ?? []).length > 0 && (
          <select value={eventId} onChange={(e) => setEventId(e.target.value)} aria-label="Event">
            <option value="">All events</option>
            {opts!.events.map((e) => (
              <option key={e.id} value={e.id}>
                {e.title}
              </option>
            ))}
          </select>
        )}
        {services.length > 0 && (
          <select value={service} onChange={(e) => setService(e.target.value)} aria-label="Service">
            <option value="">All services</option>
            {services.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        )}
      </div>
      {statsError && <Alert>{statsError}</Alert>}
      {!statsError && <StatCards stats={stats} guestsHref={(s) => `${p("/guests")}?status=${s}`} />}
      {stats && (
        <p className="fir-legend">
          {stats.cards.registrations.value} registrations · {stats.linkActivity.shared} shares started · {stats.linkActivity.opens} link opens. “Sent” only counts invitations emailed through Fockis.
        </p>
      )}

      <div className="fmi-grid">
        <div className="fmi-col">
          <CampaignBanner campaign={summary.campaignsEnabled ? banner : null} onInvite={() => onInvite(banner?.participating ? banner.id : undefined)} campaignsHref={p("/campaigns")} />
          <div className="fmi-two">
            <section className="fir-card" aria-labelledby="fmi-recent-title">
              <header className="fir-card__head">
                <h2 id="fmi-recent-title">
                  <Users aria-hidden="true" /> Recent Invitation Activity
                </h2>
                <Link to={p("/history")} className="fir-more">
                  View all <ChevronRight aria-hidden="true" />
                </Link>
              </header>
              <GuestRows
                items={stats?.recent ?? (statsError ? [] : null)}
                empty={
                  <EmptyState icon={UserPlus} title="You haven't invited anyone yet" text="Share your link — when someone responds, you'll see it here.">
                    <button type="button" className="fo-btn fo-btn--primary" onClick={() => onInvite()}>
                      <UserPlus aria-hidden="true" /> Invite someone
                    </button>
                  </EmptyState>
                }
              />
            </section>
            {campaigns?.leaderboardVisible && <RankingPanel board={board} href={p("/campaigns")} />}
          </div>
        </div>
        <div className="fmi-col">
          {summary.memberLinksEnabled ? (
            <>
              <LinkPanel organizationId={organizationId} link={general} organization={orgBrand} defaultText={visitPurpose?.message ?? `You're invited to ${orgBrand.name}!`} onCreate={() => void createLink()} qrEnabled={Boolean(summary.qrEnabled)} />
              {linkError && <Alert>{linkError}</Alert>}
            </>
          ) : (
            <Alert tone="info">Member invitation links are turned off by the organization.</Alert>
          )}
          <section className="fir-card" aria-labelledby="fmi-ach-title">
            <header className="fir-card__head">
              <h2 id="fmi-ach-title">
                <Trophy aria-hidden="true" /> My Achievements
              </h2>
              <Link to={p("/achievements")} className="fir-more">
                View all <ChevronRight aria-hidden="true" />
              </Link>
            </header>
            {!achievements ? (
              <Skeleton height={120} />
            ) : showList.length === 0 ? (
              <p className="fmm-muted">No distinctions offered yet.</p>
            ) : (
              <div className="fir-awards">
                {showList.map((a) => (
                  <AchievementTile key={a.key} a={a} />
                ))}
              </div>
            )}
          </section>
          <NextMilestonePanel m={achievements ? achievements.nextMilestone : undefined} onInvite={() => onInvite(achievements?.nextMilestone?.campaignId)} />
          <section className="fir-card" aria-labelledby="fmi-pref-title">
            <h2 id="fmi-pref-title" className="fir-card__title">
              <Settings2 aria-hidden="true" /> My choices
            </h2>
            <label className="fir-check">
              <input type="checkbox" checked={Boolean(prefs?.hideName)} onChange={(e) => void savePrefs({ hideName: e.target.checked })} /> Hide my name on leaderboards other members see
            </label>
            <label className="fir-check">
              <input type="checkbox" checked={prefs?.notify !== false} onChange={(e) => void savePrefs({ notify: e.target.checked })} /> Notify me about my guests, milestones and rewards
            </label>
            <label className="fir-check">
              <input type="checkbox" checked={prefs?.notifyCampaigns !== false} onChange={(e) => void savePrefs({ notifyCampaigns: e.target.checked })} /> Notify me about campaigns (new, ending, results)
            </label>
            <p className="fmm-muted">Taking part is always voluntary.</p>
          </section>
        </div>
      </div>
    </>
  );
}
