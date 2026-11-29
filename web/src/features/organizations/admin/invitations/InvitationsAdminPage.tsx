/**
 * InvitationsAdminPage — /organizations/:organizationId/admin/invitations[/:tab]
 *
 * Invitations & Recognition inside the existing admin shell: header, tabs (in
 * step with the sidebar sub-menu), global filters kept in the address so they
 * follow you between tabs, and each section. Every number comes from the
 * server; nothing is shown when there is nothing to compare.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, NavLink, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Award,
  BarChart3,
  CalendarDays,
  ChevronRight,
  Download,
  Gift,
  LayoutGrid,
  Link2,
  Mail,
  Megaphone,
  QrCode,
  Send,
  Settings,
  Target,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  Zap,
} from "lucide-react";

import { invitationsApi, downloadInvitationExport, type Campaign, type Chart, type Options, type Overview } from "../../invitations/invitationsApi";
import { useOrgAdmin } from "../../hooks/useOrgAdmin";
import AdminGate from "../../ui/AdminGate";
import { Alert, Avatar, EmptyState, Skeleton, errorMessage } from "../../ui/orgUi";
import { ActivityChart, Change, FilterBar, StagePill, StatusPill, fmtDate, filtersFrom, toQuery, type Filters } from "./invitationParts";
import InvitationRecordsTab, { GenerateLinkDialog } from "./InvitationRecordsTab";
import InvitationCampaignsTab, { CampaignDetailView } from "./InvitationCampaignsTab";
import CampaignWizard from "./CampaignWizard";
import InvitationLeaderboardTab from "./InvitationLeaderboardTab";
import InvitationRewardsTab from "./InvitationRewardsTab";
import InvitationReportsTab from "./InvitationReportsTab";
import InvitationSettingsTab from "./InvitationSettingsTab";
import "../../styles/OrganizationAdminScreens.scss";
import "../../styles/MemberManagement.scss";
import "../../connect/connect.scss";
import "./invitations.scss";

export const INVITE_TABS = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "records", label: "Invitation Records", icon: Users },
  { id: "campaigns", label: "Campaigns", icon: Megaphone },
  { id: "leaderboard", label: "Leaderboard", icon: Trophy },
  { id: "rewards", label: "Rewards & Distinctions", icon: Award },
  { id: "reports", label: "Reports", icon: BarChart3 },
  { id: "settings", label: "Settings", icon: Settings },
] as const;
export type InviteTab = (typeof INVITE_TABS)[number]["id"];

export default function InvitationsAdminPage(): React.JSX.Element {
  const { organizationId = "", tab: tabParam, campaignId } = useParams<{ organizationId: string; tab?: string; campaignId?: string }>();
  const state = useOrgAdmin(organizationId);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const wizard = campaignId === "new" || params.get("edit") === "1";
  const tab: InviteTab = campaignId ? "campaigns" : ((INVITE_TABS.map((t) => t.id) as string[]).includes(tabParam ?? "") ? (tabParam as InviteTab) : "overview");
  const p = (s: string) => `/organizations/${encodeURIComponent(organizationId)}${s}`;
  const root = p("/admin/invitations");
  const filters = filtersFrom(params);
  const [options, setOptions] = useState<Options | null>(null);
  const [campaignNames, setCampaignNames] = useState<{ id: string; name: string }[]>([]);
  const allowed = state.allowed === true && state.can("view_invitations");

  useEffect(() => {
    if (!allowed) return;
    const c = new AbortController();
    invitationsApi.options(organizationId, c.signal).then((o) => !c.signal.aborted && setOptions(o)).catch(() => undefined);
    invitationsApi
      .campaigns(organizationId, { status: "all" }, c.signal)
      .then((r) => !c.signal.aborted && setCampaignNames(r.items.map((x) => ({ id: x.id, name: x.name }))))
      .catch(() => undefined);
    return () => c.abort();
  }, [allowed, organizationId]);

  const setFilters = useCallback(
    (patch: Partial<Filters>) => {
      const q = new URLSearchParams(params);
      for (const [k, v] of Object.entries(patch)) {
        if (v) q.set(k, String(v));
        else q.delete(k);
      }
      setParams(q, { replace: true });
    },
    [params, setParams],
  );
  // Tabs keep the filters (same address query).
  const tabHref = (id: InviteTab) => `${id === "overview" ? root : `${root}/${id}`}${params.toString() ? `?${params.toString()}` : ""}`;

  return (
    <AdminGate state={state} organizationId={organizationId} returnTo={root}>
      {() => {
        if (!state.can("view_invitations")) {
          return (
            <Alert>
              You don't have permission to see Invitations &amp; Recognition. The owner can grant “View invitations” in Settings &amp; Roles.
            </Alert>
          );
        }
        const orgName = state.org?.name ?? "Organization";
        const org = { name: orgName, logoUrl: (state.org as { logoUrl?: string | null } | null)?.logoUrl ?? null };
        const canCampaigns = state.can("manage_campaigns");
        return (
          <div className="fmm fir">
            <header className="fir-hero">
              <div>
                <span className="fir-hero__eyebrow">Organization Administration</span>
                <h1>Invitations &amp; Recognition</h1>
                <p>Create invitation campaigns, track invited guests, and recognize members who bring people to your organization.</p>
              </div>
              {canCampaigns && !wizard && (
                <Link to={`${root}/campaigns/new`} className="fir-btn fir-btn--gold">
                  <Megaphone aria-hidden="true" /> Create Campaign
                </Link>
              )}
            </header>

            <nav className="fir-tabs" aria-label="Invitations & Recognition sections">
              {INVITE_TABS.map((t) => (
                <NavLink key={t.id} to={tabHref(t.id)} end={t.id === "overview"} className={() => "fir-tab" + (tab === t.id ? " is-on" : "")} aria-current={tab === t.id ? "page" : undefined}>
                  <t.icon aria-hidden="true" /> {t.label}
                </NavLink>
              ))}
            </nav>

            {wizard ? (
              <CampaignWizard organizationId={organizationId} campaignId={campaignId === "new" ? undefined : campaignId} options={options} onDone={(id) => navigate(id ? `${root}/campaigns/${id}` : `${root}/campaigns`)} />
            ) : campaignId ? (
              <CampaignDetailView organizationId={organizationId} campaignId={campaignId} organization={org} can={state.can} />
            ) : (
              <>
                {["overview", "records", "leaderboard", "reports"].includes(tab) && <FilterBar filters={filters} options={options} onChange={setFilters} campaigns={campaignNames} />}
                {tab === "overview" && <OverviewTab organizationId={organizationId} filters={filters} root={root} organization={org} options={options} tabHref={tabHref} />}
                {tab === "records" && <InvitationRecordsTab organizationId={organizationId} filters={filters} options={options} organization={org} can={state.can} />}
                {tab === "campaigns" && <InvitationCampaignsTab organizationId={organizationId} root={root} can={state.can} />}
                {tab === "leaderboard" && <InvitationLeaderboardTab organizationId={organizationId} filters={filters} campaigns={campaignNames} onCampaign={(id) => setFilters({ campaignId: id })} />}
                {tab === "rewards" && <InvitationRewardsTab organizationId={organizationId} can={state.can} campaigns={campaignNames} />}
                {tab === "reports" && <InvitationReportsTab organizationId={organizationId} filters={filters} can={state.can} />}
                {tab === "settings" && <InvitationSettingsTab organizationId={organizationId} />}
              </>
            )}
          </div>
        );
      }}
    </AdminGate>
  );
}

/* ================================================================ overview */

const CARDS = [
  { key: "invitationsSent", label: "Invitations Sent", hint: "Confirmed by email delivery", icon: Send, tone: "blue", status: "sent" },
  { key: "accepted", label: "Accepted Invitations", hint: "Guests who responded", icon: Mail, tone: "green", status: "accepted" },
  { key: "guestsAttended", label: "Guests Attended", hint: "Verified attendance, unique guests", icon: Users, tone: "violet", status: "attended" },
  { key: "membershipRequests", label: "Membership Requests", hint: "After an invitation", icon: UserPlus, tone: "gold", status: "membership_requested" },
  { key: "becameMembers", label: "Became Members", hint: "Requests approved", icon: UserCheck, tone: "teal", status: "membership_approved" },
] as const;

function OverviewTab({
  organizationId,
  filters,
  root,
  organization,
  options,
  tabHref,
}: {
  organizationId: string;
  filters: Filters;
  root: string;
  organization: { name: string; logoUrl: string | null };
  options: Options | null;
  tabHref: (id: InviteTab) => string;
}) {
  const [data, setData] = useState<Overview | null>(null);
  const [chart, setChart] = useState<Chart | null>(null);
  const [error, setError] = useState("");
  const [unit, setUnit] = useState<"day" | "week" | "month" | "year">("month");
  const [selected, setSelected] = useState(0);
  const [linkOpen, setLinkOpen] = useState<false | "link" | "qr">(false);
  const [exporting, setExporting] = useState(false);
  const query = useMemo(() => toQuery(filters), [filters]);
  const key = JSON.stringify(query);

  useEffect(() => {
    const c = new AbortController();
    setError("");
    invitationsApi
      .overview(organizationId, query, c.signal)
      .then((d) => !c.signal.aborted && setData(d))
      .catch((e) => !c.signal.aborted && setError(errorMessage(e, "The overview could not be loaded.")));
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, key]);

  useEffect(() => {
    const c = new AbortController();
    invitationsApi
      .chart(organizationId, { ...query, unit }, c.signal)
      .then((d) => !c.signal.aborted && setChart(d))
      .catch(() => !c.signal.aborted && setChart(null));
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, key, unit]);

  if (error) return <Alert>{error}</Alert>;
  const campaign: Campaign | null = data?.campaigns[Math.min(selected, (data?.campaigns.length ?? 1) - 1)] ?? null;
  const cmpLabel = data?.period.comparedWith?.label;

  async function exportReport() {
    setExporting(true);
    try {
      await downloadInvitationExport(organizationId, { ...query, type: "records", format: "xlsx" });
    } catch (e) {
      setError(errorMessage(e, "The report could not be exported."));
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      {data && !data.settings.enabled && <Alert tone="warn">Invitations &amp; Recognition is turned off. Members' links stop working until it is turned on in Settings.</Alert>}
      <div className="fir-stats" role="list">
        {CARDS.map((c) => {
          const card = data?.cards[c.key];
          return (
            <Link key={c.key} role="listitem" to={`${tabHref("records")}${tabHref("records").includes("?") ? "&" : "?"}status=${c.status}`} className={`fir-stat fir-stat--${c.tone}`} title={c.hint}>
              <span className="fir-stat__icon" aria-hidden="true">
                <c.icon />
              </span>
              <span>
                <strong>{card ? card.value.toLocaleString() : <Skeleton height={24} width={44} />}</strong>
                <span className="fir-stat__label">{c.label}</span>
                {card && <Change value={card.change} label={cmpLabel} />}
              </span>
            </Link>
          );
        })}
      </div>
      {data && (
        <p className="fir-legend">
          {data.extra.uniqueGuests.toLocaleString()} unique invited guests · {data.cards.registrations.value.toLocaleString()} registrations · {data.extra.linkOpens.toLocaleString()} link opens (counted separately, never as invitations)
          {data.extra.flagged > 0 && (
            <>
              {" "}
              ·{" "}
              <Link to={`${tabHref("records")}${tabHref("records").includes("?") ? "&" : "?"}status=flagged`} className="fir-warnlink">
                {data.extra.flagged} need review
              </Link>
            </>
          )}
        </p>
      )}

      <div className="fir-grid">
        {/* -------------------------------------------------- campaign banner */}
        <section className="fir-banner" aria-label="Current campaign" style={campaign?.coverUrl ? ({ "--fir-cover": `url("${campaign.coverUrl.replace(/"/g, "%22")}")` } as React.CSSProperties) : undefined}>
          {!data ? (
            <Skeleton height={170} />
          ) : !campaign ? (
            <div className="fir-banner__empty">
              <Target aria-hidden="true" />
              <div>
                <h2>No campaign running</h2>
                <p>Create a campaign to give members personal invitation links, track verified guests and recognise their effort.</p>
              </div>
              {data.can.manageCampaigns && (
                <Link to={`${root}/campaigns/new`} className="fir-btn fir-btn--gold">
                  <Megaphone aria-hidden="true" /> Create Campaign
                </Link>
              )}
            </div>
          ) : (
            <>
              <div className="fir-banner__main">
                <span className="fir-banner__badge">{campaign.status === "active" ? "Active campaign" : <StatusPill status={campaign.status} />}</span>
                <h2>{campaign.name}</h2>
                <p className="fir-banner__dates">
                  <CalendarDays aria-hidden="true" /> {fmtDate(campaign.startAt, { month: "short", day: "numeric" })} – {fmtDate(campaign.endAt)}
                </p>
                {campaign.description && <p className="fir-banner__desc">{campaign.description}</p>}
                {data.campaigns.length > 1 && (
                  <label className="fir-banner__pick">
                    <span className="fo-sr">Campaign</span>
                    <select value={selected} onChange={(e) => setSelected(Number(e.target.value))}>
                      {data.campaigns.map((c, i) => (
                        <option key={c.id} value={i}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <div className="fir-banner__side">
                <h3>
                  <Target aria-hidden="true" /> Campaign progress
                </h3>
                <p className="fir-banner__count">
                  <strong>{campaign.totals.progress.value.toLocaleString()}</strong>
                  {campaign.totals.progress.target > 0 && <> / {campaign.totals.progress.target.toLocaleString()}</>} {campaign.goal.metric === "verified_guests" ? "verified guests" : "toward goal"}
                </p>
                {campaign.totals.progress.percent !== null && (
                  <div className="fir-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, campaign.totals.progress.percent)} aria-label="Campaign progress">
                    <span style={{ width: `${Math.min(100, campaign.totals.progress.percent)}%` }} />
                    <em>{campaign.totals.progress.percent}%</em>
                  </div>
                )}
                <ul>
                  {campaign.daysRemaining !== null && (
                    <li>
                      <CalendarDays aria-hidden="true" /> {campaign.status === "scheduled" ? "Starts soon · " : ""}
                      {campaign.daysRemaining} day{campaign.daysRemaining === 1 ? "" : "s"} remaining
                    </li>
                  )}
                  <li>
                    <Users aria-hidden="true" /> {campaign.totals.participants.toLocaleString()} participating member{campaign.totals.participants === 1 ? "" : "s"}
                  </li>
                </ul>
                <Link to={`${root}/campaigns/${campaign.id}`} className="fir-btn fir-btn--ghost-light">
                  Campaign details <ChevronRight aria-hidden="true" />
                </Link>
              </div>
            </>
          )}
        </section>

        {/* ---------------------------------------------------- quick actions */}
        <section className="fir-card fir-quick" aria-labelledby="fir-quick-title">
          <h2 id="fir-quick-title">
            <Zap aria-hidden="true" /> Quick Actions
          </h2>
          <div className="fir-quick__grid">
            {data?.can.manageCampaigns && (
              <Link to={`${root}/campaigns/new`} className="fir-qa fir-qa--primary">
                <Megaphone aria-hidden="true" /> Create Campaign
              </Link>
            )}
            {data?.can.manageInvitations && (
              <button type="button" className="fir-qa" onClick={() => setLinkOpen("link")}>
                <Link2 aria-hidden="true" /> Generate Invite Link
              </button>
            )}
            {data?.can.manageInvitations && data.settings.qrEnabled && (
              <button type="button" className="fir-qa" onClick={() => setLinkOpen("qr")}>
                <QrCode aria-hidden="true" /> Create QR Code
              </button>
            )}
            {(data?.can.manageRewards || data?.can.approveRewards) && (
              <Link to={tabHref("rewards")} className="fir-qa">
                <Gift aria-hidden="true" /> Manage Rewards
              </Link>
            )}
            <Link to={tabHref("records")} className="fir-qa">
              <Users aria-hidden="true" /> View Invitation Records
            </Link>
            {data?.can.export && (
              <button type="button" className="fir-qa" onClick={() => void exportReport()} disabled={exporting}>
                <Download aria-hidden="true" /> {exporting ? "Exporting…" : "Export Report"}
              </button>
            )}
          </div>
        </section>

        {/* ---------------------------------------------------------- chart */}
        <section className="fir-card fir-activity" aria-labelledby="fir-activity-title">
          <header className="fir-card__head">
            <h2 id="fir-activity-title">
              <BarChart3 aria-hidden="true" /> Invitation Activity
            </h2>
            <select value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)} aria-label="Group by">
              <option value="day">Daily</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
              <option value="year">Yearly</option>
            </select>
          </header>
          {chart ? <ActivityChart chart={chart} /> : <Skeleton height={230} />}
          {chart && <small className="fmm-muted">Times in {chart.timeZone}.</small>}
        </section>

        {/* ---------------------------------------------------- leaderboard */}
        <OverviewLeaderboard organizationId={organizationId} campaign={campaign} root={root} />

        {/* --------------------------------------------------------- recent */}
        <section className="fir-card" aria-labelledby="fir-recent-title">
          <header className="fir-card__head">
            <h2 id="fir-recent-title">
              <Users aria-hidden="true" /> Recent Invitations
            </h2>
            <Link to={tabHref("records")} className="fir-more">
              View All <ChevronRight aria-hidden="true" />
            </Link>
          </header>
          {!data ? (
            <Skeleton height={150} />
          ) : data.recent.length === 0 ? (
            <EmptyState icon={Users} title="No invitations yet" text="When guests respond to members' links, they appear here." />
          ) : (
            <div className="fmm-tablewrap">
              <table className="fmm-table fir-compact">
                <thead>
                  <tr>
                    <th>Invited guest</th>
                    <th>Invited by</th>
                    <th>Purpose</th>
                    <th>Status</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <span className="fmm-person__name">{r.guestName ?? r.reference}</span>
                      </td>
                      <td>{r.inviter?.name ?? "Shared link"}</td>
                      <td>{r.event?.title ?? r.campaign?.name ?? r.purpose.replace("_", " ")}</td>
                      <td>
                        <StagePill stage={r.stage} />
                      </td>
                      <td>{fmtDate(r.lastActivityAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* --------------------------------------------------------- rewards */}
        <section className="fir-card" aria-labelledby="fir-rewards-title">
          <header className="fir-card__head">
            <h2 id="fir-rewards-title">
              <Award aria-hidden="true" /> Rewards &amp; Distinctions
            </h2>
            <Link to={tabHref("rewards")} className="fir-more">
              Manage Rewards <ChevronRight aria-hidden="true" />
            </Link>
          </header>
          {!data ? (
            <Skeleton height={150} />
          ) : !data.settings.rewardsEnabled ? (
            <p className="fmm-muted">Rewards are turned off in Settings.</p>
          ) : data.rewards.length === 0 ? (
            <EmptyState icon={Award} title="No distinctions yet" text="Create distinctions such as “Community Ambassador” to recognise members." />
          ) : (
            <div className="fir-awards">
              {data.rewards.map((r) => (
                <div key={r.id} className={`fir-award fir-award--${r.tier}`}>
                  {r.imageUrl ? <img src={r.imageUrl} alt="" /> : <Award aria-hidden="true" className="fir-award__icon" />}
                  <strong>{r.name}</strong>
                  {r.description && <span>{r.description}</span>}
                  {(r.campaign || r.eligibility) && <small>{[r.campaign, r.eligibility].filter(Boolean).join(" · ")}</small>}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {linkOpen && <GenerateLinkDialog organizationId={organizationId} organization={organization} options={options} initialKind={linkOpen === "qr" ? "campaign" : "member"} onClose={() => setLinkOpen(false)} />}
    </>
  );
}

function OverviewLeaderboard({ organizationId, campaign, root }: { organizationId: string; campaign: Campaign | null; root: string }) {
  const [rows, setRows] = useState<{ rank: number; name: string; avatarUrl: string | null; score: number; accepted: number }[] | null>(null);
  useEffect(() => {
    const c = new AbortController();
    const q = campaign ? { campaignId: campaign.id } : { year: String(new Date().getFullYear()) };
    invitationsApi
      .leaderboard(organizationId, q, c.signal)
      .then((d) => !c.signal.aborted && setRows(d.standings.filter((s) => s.score > 0 || s.accepted > 0).slice(0, 5).map((s) => ({ rank: s.rank, name: s.member.name, avatarUrl: s.member.avatarUrl, score: s.score, accepted: s.accepted }))))
      .catch(() => !c.signal.aborted && setRows([]));
    return () => c.abort();
  }, [organizationId, campaign]);
  const max = Math.max(1, ...(rows ?? []).map((r) => r.score));
  return (
    <section className="fir-card" aria-labelledby="fir-lb-title">
      <header className="fir-card__head">
        <h2 id="fir-lb-title">
          <Trophy aria-hidden="true" /> Invitation Leaderboard <small>{campaign ? "(current campaign)" : "(this year)"}</small>
        </h2>
        <Link to={`${root}/leaderboard${campaign ? `?campaignId=${campaign.id}` : ""}`} className="fir-more">
          View All <ChevronRight aria-hidden="true" />
        </Link>
      </header>
      {!rows ? (
        <Skeleton height={160} />
      ) : rows.length === 0 ? (
        <EmptyState icon={Trophy} title="No ranking yet" text="Members appear here once their guests respond." />
      ) : (
        <ol className="fir-lb">
          {rows.map((r) => (
            <li key={`${r.rank}-${r.name}`}>
              <span className={`fir-rank fir-rank--${r.rank <= 3 ? ["gold", "silver", "bronze"][r.rank - 1] : "plain"}`}>{r.rank}</span>
              <Avatar name={r.name} url={r.avatarUrl} />
              <span className="fir-lb__who">
                <strong>{r.name}</strong>
                <small>
                  {r.score} verified · {r.accepted} accepted
                </small>
              </span>
              <span className="fir-lb__bar" aria-hidden="true">
                <span style={{ width: `${(r.score / max) * 100}%` }} />
              </span>
              <strong className="fir-lb__score">{r.score}</strong>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
