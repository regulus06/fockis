/**
 * My Invitations sub-pages: invited guests, campaigns (+ leaderboard),
 * achievements, rewards, history. All data is the member's own.
 */

import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Award, CalendarDays, CheckCircle2, Download, FileText, Gift, Link2, Printer, Search, Share2, Trophy, UserPlus, Users } from "lucide-react";

import { Dialog, StagePill, StatusPill, fmtDate, printCertificate } from "../../admin/invitations/invitationParts";
import { Alert, Avatar, EmptyState, Pagination, Skeleton, errorMessage } from "../../ui/orgUi";
import {
  STAGE_LABEL,
  TARGET_LABEL,
  downloadMySummary,
  invitationsApi,
  METRIC_LABEL,
  type Achievement,
  type MemberCampaign,
  type MemberGuest,
  type MemberLeaderboard,
  type MemberReward,
  type MemberYear,
  type Milestone,
  type Stage,
} from "../invitationsApi";
import { AchievementTile, NextMilestonePanel } from "./memberParts";

/* ================================================================== guests */

export function GuestsPage({ organizationId, campaigns, onInvite }: { organizationId: string; campaigns: { id: string; name: string }[]; onInvite: () => void }) {
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "";
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [year, setYear] = useState("");
  const [campaignId, setCampaignId] = useState("");
  const [attendance, setAttendance] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: MemberGuest[]; total: number; page: number; pageSize: number } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);
  useEffect(() => setPage(1), [status, debounced, year, campaignId, attendance]);
  useEffect(() => {
    const c = new AbortController();
    setError("");
    invitationsApi
      .memberGuests(organizationId, { status: status || undefined, search: debounced || undefined, year: year || undefined, campaignId: campaignId || undefined, attendance: attendance || undefined, page, pageSize: 15 }, c.signal)
      .then((d) => !c.signal.aborted && setData(d))
      .catch((e) => !c.signal.aborted && setError(errorMessage(e, "Your invitations could not be loaded.")));
    return () => c.abort();
  }, [organizationId, status, debounced, year, campaignId, attendance, page]);
  const years = Array.from({ length: 6 }, (_, i) => String(new Date().getFullYear() - i));
  return (
    <section className="fmm-card">
      <div className="fmm-toolbar">
        <label className="fmm-search">
          <span className="fo-sr">Search</span>
          <Search aria-hidden="true" />
          <input type="search" placeholder="Search by the name you gave or invitation number…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <select value={status} onChange={(e) => setParams(e.target.value ? { status: e.target.value } : {}, { replace: true })} aria-label="Status">
          <option value="">All statuses</option>
          {(Object.keys(STAGE_LABEL) as Stage[]).map((s) => (
            <option key={s} value={s}>
              {STAGE_LABEL[s]}
            </option>
          ))}
        </select>
        <select value={attendance} onChange={(e) => setAttendance(e.target.value)} aria-label="Attendance">
          <option value="">Attended or not</option>
          <option value="yes">Attended</option>
          <option value="no">Not yet attended</option>
        </select>
        <select value={year} onChange={(e) => setYear(e.target.value)} aria-label="Year">
          <option value="">All years</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        {campaigns.length > 0 && (
          <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)} aria-label="Campaign">
            <option value="">All campaigns</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {error && (
        <div className="fmm-card--pad">
          <Alert>{error}</Alert>
        </div>
      )}
      <p className="fir-note">You see the name you entered, or the guest's first name and initial when the organization allows it — never their contact details or answers.</p>
      {!data ? (
        !error && (
          <div className="fmm-card--pad">
            <Skeleton height={220} />
          </div>
        )
      ) : data.items.length === 0 ? (
        <EmptyState icon={Users} title="No invitations here yet" text="Invite someone and follow their response here.">
          <button type="button" className="fo-btn fo-btn--primary" onClick={onInvite}>
            <UserPlus aria-hidden="true" /> Invite someone
          </button>
        </EmptyState>
      ) : (
        <div className="fmm-tablewrap fmi-table">
          <table className="fmm-table">
            <thead>
              <tr>
                <th>Guest</th>
                <th>Purpose</th>
                <th>Event / service</th>
                <th>Campaign</th>
                <th>Invited</th>
                <th>Status</th>
                <th>Registered</th>
                <th>Attended</th>
                <th>Last activity</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((g) => (
                <tr key={g.reference}>
                  <td data-label="Guest">
                    <span className="fir-who">
                      <span className="fmi-initials" aria-hidden="true">
                        {g.initials}
                      </span>
                      <span>
                        {g.guest}
                        {g.underReview && <small className="fir-tag">being reviewed</small>}
                      </span>
                    </span>
                  </td>
                  <td data-label="Purpose">{TARGET_LABEL[g.purpose] ?? g.purpose}</td>
                  <td data-label="Event / service">{g.event ?? g.service ?? "—"}</td>
                  <td data-label="Campaign">{g.campaign ?? "—"}</td>
                  <td data-label="Invited">{fmtDate(g.invitedAt)}</td>
                  <td data-label="Status">
                    <StagePill stage={g.stage} />
                  </td>
                  <td data-label="Registered">{g.registered ? fmtDate(g.registeredAt) : "No"}</td>
                  <td data-label="Attended">{g.attended ? fmtDate(g.attendedAt) : "No"}</td>
                  <td data-label="Last activity">{fmtDate(g.lastActivityAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} noun="invitations" />}
    </section>
  );
}

/* =============================================================== campaigns */

export function CampaignsPage({ organizationId, items, leaderboardVisible, onInvite, onChanged }: { organizationId: string; items: MemberCampaign[] | null; leaderboardVisible: boolean; onInvite: (campaignId?: string) => void; onChanged: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [board, setBoard] = useState<MemberLeaderboard | null>(null);
  async function join(c: MemberCampaign) {
    setBusy(c.id);
    setError("");
    try {
      await invitationsApi.myJoin(organizationId, c.id);
      onChanged();
    } catch (e) {
      setError(errorMessage(e, "You couldn't join this campaign."));
    } finally {
      setBusy("");
    }
  }
  async function openBoard(c: MemberCampaign) {
    try {
      setBoard(await invitationsApi.memberLeaderboard(organizationId, c.id));
    } catch (e) {
      setError(errorMessage(e, "The leaderboard is not available."));
    }
  }
  if (!items) return <Skeleton height={300} />;
  return (
    <>
      {error && <Alert>{error}</Alert>}
      {items.length === 0 ? (
        <EmptyState icon={Trophy} title="No campaigns" text="When the organization publishes an invitation campaign, it appears here." />
      ) : (
        <div className="fmi-campaigns">
          {items.map((c) => (
            <article key={c.id} className="fmi-ccard">
              <div className="fmi-ccard__cover" style={c.coverUrl ? { backgroundImage: `url("${c.coverUrl.replace(/"/g, "%22")}")` } : undefined} aria-hidden="true" />
              <div className="fmi-ccard__body">
                <div className="fir-wrap">
                  <StatusPill status={c.status} />
                  {c.participating && <span className="fir-tag">You're taking part</span>}
                  {c.final && <span className="fir-tag">Results final</span>}
                </div>
                <h3>{c.name}</h3>
                {c.description && <p>{c.description}</p>}
                <p className="fmm-muted">
                  <CalendarDays aria-hidden="true" className="fmi-ico" /> {fmtDate(c.startAt)} – {fmtDate(c.endAt)}
                  {c.daysRemaining !== null ? ` · ${c.daysRemaining} days left` : ""}
                </p>
                <p className="fmm-muted">{c.requirements}</p>
                {c.progress && (
                  <div className="fmi-next">
                    <span className="fir-progress fir-progress--sm" aria-label="My progress">
                      <span style={{ width: `${c.progress.percent ?? (c.progress.score > 0 ? 100 : 0)}%` }} />
                    </span>
                    <strong>
                      {c.progress.score}
                      {c.progress.goal ? ` / ${c.progress.goal}` : ""} {METRIC_LABEL[c.metric].toLowerCase()}
                    </strong>
                  </div>
                )}
                {c.ranking && (
                  <p>
                    <Trophy aria-hidden="true" className="fmi-ico" /> Position {c.ranking.rank} of {c.ranking.of}
                    {c.final ? "" : " (provisional)"}
                  </p>
                )}
                {c.prizes.length > 0 && (
                  <div className="fmi-prizes" aria-label="Rewards">
                    {c.prizes.map((pr, i) => (
                      <span key={i} className={`fmi-prize fmi-prize--${pr.tier}`}>
                        <Award aria-hidden="true" /> {pr.kind === "position" ? `#${pr.position}` : pr.kind === "milestone" ? `${pr.milestone}+` : "Qualify"}: {pr.title || "Recognition"}
                      </span>
                    ))}
                  </div>
                )}
                <details>
                  <summary>Rules</summary>
                  <ul className="fir-rules">
                    {c.rules.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </details>
                <div className="fir-wrap fmi-ccard__actions">
                  {c.canJoin && (
                    <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" disabled={busy === c.id} onClick={() => void join(c)}>
                      <CheckCircle2 aria-hidden="true" /> Join campaign
                    </button>
                  )}
                  {c.participating && ["active", "scheduled"].includes(c.status) && (
                    <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" onClick={() => onInvite(c.id)}>
                      <UserPlus aria-hidden="true" /> Invite someone
                    </button>
                  )}
                  {leaderboardVisible && c.participating && (
                    <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => void openBoard(c)}>
                      <Trophy aria-hidden="true" /> {c.final ? "Final results" : "Leaderboard"}
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      {board && <LeaderboardDialog board={board} onClose={() => setBoard(null)} />}
    </>
  );
}

export function LeaderboardDialog({ board, onClose }: { board: MemberLeaderboard; onClose: () => void }) {
  return (
    <Dialog title={`${board.campaign.name} — ${board.final ? "final results" : "leaderboard"}`} onClose={onClose} wide>
      <p className={board.final ? "fmi-final" : "fmm-muted"}>
        {board.final ? "These results are final." : "Provisional ranking — it changes as attendance is verified and is final only after the organization reviews it."} {board.participants} taking part · ranked by{" "}
        {METRIC_LABEL[board.campaign.metric].toLowerCase()}.
      </p>
      <ol className="fir-lb fir-lb--full">
        {board.items.map((r) => (
          <li key={`${r.rank}-${r.name}-${r.me}`} className={r.me ? "fmi-me" : ""} style={{ gridTemplateColumns: "30px 36px minmax(0,1fr) auto" }}>
            <span className={`fir-rank fir-rank--${r.rank <= 3 ? ["gold", "silver", "bronze"][r.rank - 1] : "plain"}`}>{r.rank}</span>
            <Avatar name={r.name} url={r.avatarUrl} />
            <span className="fir-lb__who">
              <strong>{r.me ? `${r.name} (you)` : r.name}</strong>
              {r.achievements.length > 0 && <small>{r.achievements.join(" · ")}</small>}
            </span>
            <strong className="fir-lb__score">{r.score}</strong>
          </li>
        ))}
      </ol>
      <details>
        <summary>Rules</summary>
        <ul className="fir-rules">
          {board.campaign.rules.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </details>
    </Dialog>
  );
}

/* ============================================================ achievements */

export function AchievementsPage({ organizationId, data, onInvite, onChanged }: { organizationId: string; data: { items: Achievement[]; nextMilestone: Milestone | null; publicRecognition: boolean } | null; onInvite: () => void; onChanged: () => void }) {
  const [error, setError] = useState("");
  if (!data) return <Skeleton height={300} />;
  const groups: [string, Achievement["status"]][] = [
    ["Earned", "earned"],
    ["Pending approval", "pending"],
    ["In progress", "in_progress"],
    ["Available to earn", "locked"],
  ];
  async function cert(a: Achievement) {
    if (!a.awardId) return;
    try {
      const c = await invitationsApi.myCertificate(organizationId, a.awardId);
      if (!printCertificate(c)) setError("Allow pop-ups to open the certificate (then save it as PDF).");
    } catch (e) {
      setError(errorMessage(e, "The certificate could not be opened."));
    }
  }
  async function toggle(a: Achievement, show: boolean) {
    if (!a.awardId) return;
    try {
      await invitationsApi.myAward(organizationId, a.awardId, { showOnProfile: show });
      onChanged();
    } catch (e) {
      setError(errorMessage(e, "Your choice could not be saved."));
    }
  }
  return (
    <>
      {error && <Alert>{error}</Alert>}
      <NextMilestonePanel m={data.nextMilestone} onInvite={onInvite} />
      {data.items.length === 0 && <EmptyState icon={Award} title="No achievements yet" text="Distinctions appear here when the organization offers them or awards you one." />}
      {groups.map(([label, st]) => {
        const list = data.items.filter((a) => a.status === st);
        if (!list.length) return null;
        return (
          <section key={st} className="fir-card">
            <h2 className="fir-card__title">{label}</h2>
            <div className="fir-awards fir-awards--grid">
              {list.map((a) => (
                <div key={a.key} className="fmi-achwrap">
                  <AchievementTile a={a} />
                  {a.campaign && <small className="fmm-muted">{a.campaign}</small>}
                  {st === "earned" && (
                    <div className="fir-wrap">
                      {a.certificate && (
                        <button type="button" className="fir-linkbtn" onClick={() => void cert(a)}>
                          <FileText aria-hidden="true" /> Certificate (PDF)
                        </button>
                      )}
                      {data.publicRecognition && (
                        <label className="fir-check">
                          <input type="checkbox" checked={Boolean(a.showOnProfile)} onChange={(e) => void toggle(a, e.target.checked)} /> Show on my profile
                        </label>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

/* ================================================================= rewards */

const REWARD_STATUS: Record<MemberReward["status"], string> = {
  pending_approval: "Pending approval",
  awarded: "Awarded",
  available_to_claim: "Available to claim",
  claimed: "Claimed",
  distributed: "Distributed",
  expired: "Expired",
  cancelled: "Cancelled",
};

export function RewardsPage({ organizationId }: { organizationId: string }) {
  const [data, setData] = useState<{ items: MemberReward[]; enabled: boolean } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    invitationsApi
      .memberRewards(organizationId, c.signal)
      .then((d) => !c.signal.aborted && setData(d))
      .catch((e) => !c.signal.aborted && setError(errorMessage(e, "Your rewards could not be loaded.")));
    return () => c.abort();
  }, [organizationId, reload]);
  async function claim(r: MemberReward) {
    if (!window.confirm(`Claim "${r.name}"? The organization will arrange how you receive it.`)) return;
    try {
      await invitationsApi.memberClaim(organizationId, r.id);
      setNotice(`You claimed "${r.name}". The organization has been told.`);
      setReload((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e, "This reward could not be claimed."));
    }
  }
  async function cert(r: MemberReward) {
    try {
      const c = await invitationsApi.myCertificate(organizationId, r.id);
      if (!printCertificate(c)) setError("Allow pop-ups to open the certificate (then save it as PDF).");
    } catch (e) {
      setError(errorMessage(e, "The certificate could not be opened."));
    }
  }
  async function share(r: MemberReward) {
    if (!r.verifyUrl) return;
    try {
      if (navigator.share) await navigator.share({ title: r.name, url: r.verifyUrl });
      else {
        await navigator.clipboard.writeText(r.verifyUrl);
        setNotice("Verification link copied.");
      }
    } catch {
      /* cancelled */
    }
  }
  if (error && !data) return <Alert>{error}</Alert>;
  if (!data) return <Skeleton height={260} />;
  if (!data.enabled) return <EmptyState icon={Gift} title="Rewards are not offered" text="This organization doesn't use rewards." />;
  return (
    <section className="fir-card">
      {notice && <Alert tone="ok">{notice}</Alert>}
      {error && <Alert>{error}</Alert>}
      {data.items.length === 0 ? (
        <EmptyState icon={Gift} title="No rewards yet" text="Rewards appear here when the organization awards you one." />
      ) : (
        <ul className="fmi-rewards">
          {data.items.map((r) => (
            <li key={r.id} className={`fir-award--${r.tier}`}>
              {r.imageUrl ? <img src={r.imageUrl} alt="" /> : <Gift aria-hidden="true" className="fir-award__icon" />}
              <div>
                <strong>{r.name}</strong>
                <span className={`fir-astatus fir-astatus--${r.status === "available_to_claim" ? "claimed" : r.status === "pending_approval" ? "pending_review" : r.status === "expired" ? "cancelled" : r.status}`}>{REWARD_STATUS[r.status]}</span>
                <small className="fmm-muted">
                  {[r.campaign, r.awardedAt ? `Awarded ${fmtDate(r.awardedAt)}` : null, r.expiresAt ? `Expires ${fmtDate(r.expiresAt)}` : null, r.value ? (r.value.amountMinor / 100).toLocaleString(undefined, { style: "currency", currency: r.value.currency }) : null]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
                {r.eligibility && <small>{r.eligibility}</small>}
                {r.instructions && <p className="fir-pre">{r.instructions}</p>}
                <div className="fir-wrap">
                  {r.canClaim && (
                    <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" onClick={() => void claim(r)}>
                      Claim
                    </button>
                  )}
                  {r.certificate && (
                    <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => void cert(r)}>
                      <Printer aria-hidden="true" /> Certificate
                    </button>
                  )}
                  {r.verifyUrl && (
                    <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => void share(r)}>
                      <Share2 aria-hidden="true" /> Share verification
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="fmm-muted">Fockis never sends money or gift cards automatically — the organization approves and hands out rewards.</p>
    </section>
  );
}

/* ================================================================= history */

export function HistoryPage({ organizationId, campaigns, onInvite }: { organizationId: string; campaigns: { id: string; name: string }[]; onInvite: () => void }) {
  const [data, setData] = useState<MemberYear[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const c = new AbortController();
    invitationsApi
      .memberHistory(organizationId, c.signal)
      .then((d) => !c.signal.aborted && setData(d.years))
      .catch((e) => !c.signal.aborted && setError(errorMessage(e, "Your history could not be loaded.")));
    return () => c.abort();
  }, [organizationId]);
  return (
    <>
      <section className="fir-card fir-report">
        <header className="fir-card__head">
          <h2>
            <CalendarDays aria-hidden="true" /> Year by year
          </h2>
          <span className="fir-wrap fir-noprint">
            <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => void downloadMySummary(organizationId).catch((e) => setError(errorMessage(e, "The export failed.")))}>
              <Download aria-hidden="true" /> CSV
            </button>
            <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => window.print()}>
              <Printer aria-hidden="true" /> Print / PDF
            </button>
          </span>
        </header>
        {error && <Alert>{error}</Alert>}
        {!data ? (
          !error && <Skeleton height={160} />
        ) : data.length === 0 ? (
          <EmptyState icon={Link2} title="No history yet" text="Your yearly summaries appear once you start inviting.">
            <button type="button" className="fo-btn fo-btn--primary fir-noprint" onClick={onInvite}>
              <UserPlus aria-hidden="true" /> Invite someone
            </button>
          </EmptyState>
        ) : (
          <div className="fmm-tablewrap fmi-table">
            <table className="fmm-table fir-compact">
              <thead>
                <tr>
                  <th>Year</th>
                  <th>Sent (email)</th>
                  <th>Accepted</th>
                  <th>Registered</th>
                  <th>Attended</th>
                  <th>Member requests</th>
                  <th>Approved</th>
                  <th>Campaigns</th>
                  <th>Distinctions</th>
                  <th>Rewards received</th>
                </tr>
              </thead>
              <tbody>
                {data.map((y) => (
                  <tr key={y.year}>
                    <td data-label="Year">
                      <strong>{y.year}</strong>
                    </td>
                    <td data-label="Sent (email)">{y.invitationsSent}</td>
                    <td data-label="Accepted">{y.accepted}</td>
                    <td data-label="Registered">{y.registrations}</td>
                    <td data-label="Attended">{y.verifiedGuests}</td>
                    <td data-label="Member requests">{y.membershipRequests}</td>
                    <td data-label="Approved">{y.approvedMemberships}</td>
                    <td data-label="Campaigns">{y.campaignsParticipated}</td>
                    <td data-label="Distinctions">{y.distinctions}</td>
                    <td data-label="Rewards received">{y.rewardsReceived}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="fmm-muted">A new year never resets earlier years. Exports contain only your own totals — never a list of guests.</p>
      </section>
      <div className="fir-noprint">
        <h2 className="fir-card__title">All invitations</h2>
        <GuestsPage organizationId={organizationId} campaigns={campaigns} onInvite={onInvite} />
      </div>
    </>
  );
}
