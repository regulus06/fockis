/**
 * Campaigns — list (by status, history kept), and one campaign's page:
 * progress, rules, preview of the guest page, actions (publish, pause,
 * resume, end, cancel, archive, duplicate), results and winner approval.
 */

import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Archive, CheckCircle2, Copy, Eye, Flag, Link2, Loader2, Megaphone, Pause, Pencil, Play, Search, Square, Trophy, XCircle } from "lucide-react";

import { invitationsApi, METRIC_LABEL, TARGET_LABEL, type Campaign, type CampaignStatus, type InviteLink, type Results } from "../../invitations/invitationsApi";
import InviteQrDialog from "../../invitations/InviteQrDialog";
import { Alert, Avatar, EmptyState, Skeleton, errorMessage } from "../../ui/orgUi";
import { CAMPAIGN_STATUS_LABEL, Dialog, StatusPill, fmtDate, tierOf } from "./invitationParts";

type Can = (p: string) => boolean;

export default function InvitationCampaignsTab({ organizationId, root, can }: { organizationId: string; root: string; can: Can }) {
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<Campaign[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const c = new AbortController();
    setItems(null);
    const t = window.setTimeout(() => {
      invitationsApi
        .campaigns(organizationId, { status: status || undefined, search: search.trim() || undefined }, c.signal)
        .then((d) => !c.signal.aborted && setItems(d.items))
        .catch((e) => !c.signal.aborted && setError(errorMessage(e, "Campaigns could not be loaded.")));
    }, 200);
    return () => {
      window.clearTimeout(t);
      c.abort();
    };
  }, [organizationId, status, search]);

  return (
    <section className="fmm-card">
      <div className="fmm-toolbar">
        <label className="fmm-search">
          <span className="fo-sr">Search</span>
          <Search aria-hidden="true" />
          <input type="search" placeholder="Search campaigns…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">All except archived</option>
          <option value="current">Running or upcoming</option>
          {(Object.keys(CAMPAIGN_STATUS_LABEL) as CampaignStatus[]).map((s) => (
            <option key={s} value={s}>
              {CAMPAIGN_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        {can("manage_campaigns") && (
          <Link to={`${root}/campaigns/new`} className="fo-btn fo-btn--primary fo-btn--sm">
            <Megaphone aria-hidden="true" /> Create campaign
          </Link>
        )}
      </div>
      {error && (
        <div className="fmm-card--pad">
          <Alert>{error}</Alert>
        </div>
      )}
      {!items ? (
        <div className="fmm-card--pad">
          <Skeleton height={200} />
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon={Megaphone} title="No campaigns" text="Start from a template that fits your organization." />
      ) : (
        <div className="fir-campaigns">
          {items.map((c) => (
            <Link key={c.id} to={`${root}/campaigns/${c.id}`} className="fir-ccard">
              <span className="fir-ccard__cover" style={c.coverUrl ? { backgroundImage: `url("${c.coverUrl.replace(/"/g, "%22")}")` } : undefined} aria-hidden="true" />
              <span className="fir-ccard__body">
                <StatusPill status={c.status} />
                <strong>{c.name}</strong>
                <small>
                  {fmtDate(c.startAt)} – {fmtDate(c.endAt)}
                  {c.daysRemaining !== null && c.status === "active" ? ` · ${c.daysRemaining} days left` : ""}
                </small>
                <span className="fir-ccard__nums">
                  <span>
                    <b>{c.totals.verifiedGuests}</b> verified
                  </span>
                  <span>
                    <b>{c.totals.accepted}</b> accepted
                  </span>
                  <span>
                    <b>{c.totals.participants}</b> members
                  </span>
                </span>
                {c.totals.progress.percent !== null && (
                  <span className="fir-progress fir-progress--sm" aria-label={`${c.totals.progress.percent}% of the goal`}>
                    <span style={{ width: `${Math.min(100, c.totals.progress.percent)}%` }} />
                  </span>
                )}
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

/* ============================================================== detail view */

export function CampaignDetailView({ organizationId, campaignId, organization, can }: { organizationId: string; campaignId: string; organization: { name: string; logoUrl: string | null }; can: Can }) {
  const navigate = useNavigate();
  const root = `/organizations/${encodeURIComponent(organizationId)}/admin/invitations`;
  const [data, setData] = useState<Results | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [link, setLink] = useState<InviteLink | null>(null);
  const [preview, setPreview] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [notes, setNotes] = useState("");
  const [confirmFlagged, setConfirmFlagged] = useState(false);

  const load = useCallback(
    (signal?: AbortSignal) =>
      invitationsApi
        .results(organizationId, campaignId, signal)
        .then((d) => !signal?.aborted && setData(d))
        .catch((e) => !signal?.aborted && setError(errorMessage(e, "The campaign could not be loaded."))),
    [organizationId, campaignId],
  );
  useEffect(() => {
    const c = new AbortController();
    void load(c.signal);
    return () => c.abort();
  }, [load]);

  async function act(action: "duplicate" | "publish" | "pause" | "resume" | "end" | "cancel" | "archive") {
    let reason: string | undefined;
    if (action === "cancel") {
      reason = window.prompt("Why cancel this campaign? Its history is kept.") ?? undefined;
      if (!reason) return;
    }
    if (action === "end" && !window.confirm("End the campaign now? New activity will no longer count.")) return;
    if (action === "archive" && !window.confirm("Archive this campaign? It stays in reports and history.")) return;
    setBusy(action);
    setError("");
    setNotice("");
    try {
      const out = await invitationsApi.campaignAction(organizationId, campaignId, action, reason);
      if (action === "duplicate") {
        navigate(`${root}/campaigns/${out.id}?edit=1`);
        return;
      }
      setNotice(`Campaign ${({ publish: "published", pause: "paused", resume: "resumed", end: "ended", cancel: "cancelled", archive: "archived" } as Record<string, string>)[action]}.`);
      await load();
    } catch (e) {
      setError(errorMessage(e, "The campaign could not be changed."));
    } finally {
      setBusy("");
    }
  }

  async function campaignLink() {
    setBusy("link");
    try {
      setLink(await invitationsApi.createLink(organizationId, { kind: "campaign", campaignId }));
    } catch (e) {
      setError(errorMessage(e, "The link could not be created."));
    } finally {
      setBusy("");
    }
  }

  async function finalize() {
    setBusy("finalize");
    setError("");
    try {
      setData(await invitationsApi.finalize(organizationId, campaignId, { notes, confirmFlagged }));
      setFinalizing(false);
      setNotice("Winners approved. Results are now final.");
    } catch (e) {
      setError(errorMessage(e, "Winners could not be approved."));
    } finally {
      setBusy("");
    }
  }

  async function correction() {
    const note = window.prompt("Describe the correction (it is added to the final results and the audit log; rankings are not changed silently).");
    if (!note) return;
    try {
      setData(await invitationsApi.correction(organizationId, campaignId, note));
    } catch (e) {
      setError(errorMessage(e, "The correction could not be saved."));
    }
  }

  if (error && !data) return <Alert>{error}</Alert>;
  if (!data) return <Skeleton height={360} />;
  const c = data.campaign;
  const manage = can("manage_campaigns");
  const approve = can("approve_rewards");
  const st = c.status;

  return (
    <div className="fir-detailpage">
      <Link to={`${root}/campaigns`} className="fmm-back">
        <ArrowLeft aria-hidden="true" /> All campaigns
      </Link>
      {notice && <Alert tone="ok">{notice}</Alert>}
      {error && <Alert>{error}</Alert>}

      <section className="fir-banner fir-banner--detail" style={c.coverUrl ? ({ "--fir-cover": `url("${c.coverUrl.replace(/"/g, "%22")}")` } as React.CSSProperties) : undefined}>
        <div className="fir-banner__main">
          <span className="fir-banner__badge">
            <StatusPill status={st} />
          </span>
          <h2>{c.name}</h2>
          <p className="fir-banner__dates">
            {fmtDate(c.startAt, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" })} – {fmtDate(c.endAt, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" })} ({c.timeZone})
          </p>
          {c.description && <p className="fir-banner__desc">{c.description}</p>}
        </div>
        <div className="fir-banner__side">
          <h3>Progress</h3>
          <p className="fir-banner__count">
            <strong>{c.totals.progress.value}</strong>
            {c.totals.progress.target > 0 && <> / {c.totals.progress.target}</>} · {METRIC_LABEL[c.goal.metric].toLowerCase()}
          </p>
          {c.totals.progress.percent !== null && (
            <div className="fir-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, c.totals.progress.percent)}>
              <span style={{ width: `${Math.min(100, c.totals.progress.percent)}%` }} />
              <em>{c.totals.progress.percent}%</em>
            </div>
          )}
          <ul>
            {c.daysRemaining !== null && <li>{c.daysRemaining} days remaining</li>}
            <li>{c.totals.participants} participating members</li>
          </ul>
        </div>
      </section>

      <div className="fir-actions">
        {manage && st === "draft" && (
          <>
            <Link className="fo-btn fo-btn--secondary fo-btn--sm" to={`${root}/campaigns/${c.id}?edit=1`}>
              <Pencil aria-hidden="true" /> Edit
            </Link>
            <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" disabled={!!busy} onClick={() => void act("publish")}>
              <CheckCircle2 aria-hidden="true" /> Publish
            </button>
          </>
        )}
        {manage && ["scheduled", "active", "paused"].includes(st) && (
          <Link className="fo-btn fo-btn--secondary fo-btn--sm" to={`${root}/campaigns/${c.id}?edit=1`}>
            <Pencil aria-hidden="true" /> Edit
          </Link>
        )}
        {manage && (st === "active" || st === "scheduled") && (
          <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" disabled={!!busy} onClick={() => void act("pause")}>
            <Pause aria-hidden="true" /> Pause
          </button>
        )}
        {manage && st === "paused" && (
          <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" disabled={!!busy} onClick={() => void act("resume")}>
            <Play aria-hidden="true" /> Resume
          </button>
        )}
        {manage && ["active", "paused", "scheduled"].includes(st) && (
          <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" disabled={!!busy} onClick={() => void act("end")}>
            <Square aria-hidden="true" /> End now
          </button>
        )}
        {manage && ["draft", "scheduled", "active", "paused"].includes(st) && (
          <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" disabled={!!busy} onClick={() => void act("cancel")}>
            <XCircle aria-hidden="true" /> Cancel
          </button>
        )}
        {manage && ["completed", "cancelled"].includes(st) && (
          <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" disabled={!!busy} onClick={() => void act("archive")}>
            <Archive aria-hidden="true" /> Archive
          </button>
        )}
        {manage && (
          <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" disabled={!!busy} onClick={() => void act("duplicate")}>
            <Copy aria-hidden="true" /> Duplicate
          </button>
        )}
        <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => setPreview(true)}>
          <Eye aria-hidden="true" /> Preview
        </button>
        {can("manage_invitations") && ["scheduled", "active", "paused"].includes(st) && (
          <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" disabled={!!busy} onClick={() => void campaignLink()}>
            <Link2 aria-hidden="true" /> Campaign link &amp; QR
          </button>
        )}
        {busy && <Loader2 className="fcn-spin" aria-label="Working" />}
      </div>

      <div className="fir-two">
        <section className="fir-card">
          <h2 className="fir-card__title">Numbers</h2>
          <dl className="fir-nums">
            <div>
              <dt>Invitations sent (email)</dt>
              <dd>{c.totals.invitationsSent}</dd>
            </div>
            <div>
              <dt>Accepted</dt>
              <dd>{c.totals.accepted}</dd>
            </div>
            <div>
              <dt>Registrations</dt>
              <dd>{c.totals.registrations}</dd>
            </div>
            <div>
              <dt>Verified guests</dt>
              <dd>{c.totals.verifiedGuests}</dd>
            </div>
            <div>
              <dt>Membership requests</dt>
              <dd>{c.totals.membershipRequests}</dd>
            </div>
            <div>
              <dt>Became members</dt>
              <dd>{c.totals.becameMembers}</dd>
            </div>
          </dl>
          {data.flaggedRecords > 0 && (
            <p className="fir-warn">
              <Flag aria-hidden="true" /> {data.flaggedRecords} record(s) need review before they count.{" "}
              <Link to={`${root}/records?campaignId=${c.id}&status=flagged`}>Review</Link>
            </p>
          )}
        </section>
        <section className="fir-card">
          <h2 className="fir-card__title">Rules members see</h2>
          <ul className="fir-rules">
            {c.rulesSummary.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          {c.rules && <p className="fir-pre">{c.rules}</p>}
          <p className="fmm-muted">
            Guests go to: {TARGET_LABEL[c.target.type]} · Participants: {c.participants.mode === "all" ? "all active members" : `${c.participants.members.length} selected + groups`}
            {c.participants.voluntary ? " · members may join" : ""}
          </p>
          {c.prizes.length > 0 && (
            <>
              <h3 className="fcx-sub">Prizes</h3>
              <ul className="fir-rules">
                {c.prizes.map((p, i) => (
                  <li key={i}>
                    {p.kind === "position" ? `Position ${p.position}` : p.kind === "milestone" ? `Reach ${p.milestone}` : "Everyone who qualifies"}: {p.label || p.rewardName || "—"}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      <section className="fir-card">
        <header className="fir-card__head">
          <h2>
            <Trophy aria-hidden="true" /> {data.final ? "Final results" : "Provisional results"}
          </h2>
          {approve && st === "completed" && !data.final && (
            <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" onClick={() => setFinalizing(true)}>
              <CheckCircle2 aria-hidden="true" /> Review &amp; approve winners
            </button>
          )}
          {approve && data.final && (
            <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => void correction()}>
              Record a correction
            </button>
          )}
        </header>
        {!data.final && st !== "completed" && <p className="fmm-muted">Rankings update as attendance is verified. Winners are approved after the campaign ends.</p>}
        {data.standings.length === 0 ? (
          <EmptyState icon={Trophy} title="No results yet" text="Members appear once their guests respond." />
        ) : (
          <div className="fmm-tablewrap">
            <table className="fmm-table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Member</th>
                  <th>Score</th>
                  <th>Verified guests</th>
                  <th>Accepted</th>
                  <th>Registrations</th>
                  <th>Not counted</th>
                  <th>Eligible</th>
                  <th>Awards</th>
                </tr>
              </thead>
              <tbody>
                {data.standings.map((s) => (
                  <tr key={s.inviterId}>
                    <td>
                      <span className={`fir-rank fir-rank--${tierOf(s.rank) || "plain"}`}>{s.rank}</span>
                    </td>
                    <td>
                      <span className="fir-who">
                        <Avatar name={s.member.name} url={s.member.avatarUrl} />
                        <span>
                          {s.member.name}
                          {s.member.hideName && <small className="fmm-person__sub">Name hidden from members</small>}
                        </span>
                      </span>
                    </td>
                    <td>
                      <strong>{s.score}</strong>
                    </td>
                    <td>{s.verifiedGuests}</td>
                    <td>{s.accepted}</td>
                    <td>{s.registrations}</td>
                    <td>{s.excludedRecords || "—"}</td>
                    <td>{s.eligible ? "Yes" : "No"}</td>
                    <td>{(s.awards ?? []).map((a) => `${a.title} (${a.status.replace("_", " ")})`).join(", ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data.final && c.results.notes && <p className="fir-pre">{c.results.notes}</p>}
        {c.results.corrections.length > 0 && (
          <>
            <h3 className="fcx-sub">Corrections</h3>
            <ul className="fcx-history">
              {c.results.corrections.map((x, i) => (
                <li key={i}>
                  <strong>{fmtDate(x.at)}</strong> <span>{x.note}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="fir-card">
        <h2 className="fir-card__title">History</h2>
        <ul className="fcx-history">
          {[...c.history].reverse().map((h, i) => (
            <li key={i}>
              <strong>{h.action.replace(/_/g, " ")}</strong> <span>{fmtDate(h.at, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" })}{h.note ? ` · ${h.note}` : ""}</span>
            </li>
          ))}
        </ul>
      </section>

      {link && <InviteQrDialog link={link} organization={organization} title={`${c.name} — campaign link`} onClose={() => setLink(null)} />}
      {preview && (
        <Dialog title="What members and guests see" onClose={() => setPreview(false)} wide>
          <div className="fir-preview">
            {c.coverUrl && <img src={c.coverUrl} alt="" />}
            <h3>{c.name}</h3>
            {c.description && <p>{c.description}</p>}
            <p className="fmm-muted">
              {fmtDate(c.startAt)} – {fmtDate(c.endAt)}
            </p>
            <h4>Rules</h4>
            <ul className="fir-rules">
              {c.rulesSummary.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <h4>Guests see</h4>
            <p>“[Member's first name] invited you to {c.name} with {organization.name}. If you register, {organization.name} will know who invited you — they only see that a guest responded, not your details.”</p>
          </div>
        </Dialog>
      )}
      {finalizing && (
        <Dialog title="Approve winners" onClose={() => setFinalizing(false)}>
          <div className="fir-form">
            <p>The current ranking becomes final. Awards configured for positions and milestones are created{" "}
              for eligible members. Later changes can only be added as documented corrections.</p>
            {data.flaggedRecords > 0 && (
              <label className="fir-check">
                <input type="checkbox" checked={confirmFlagged} onChange={(e) => setConfirmFlagged(e.target.checked)} /> {data.flaggedRecords} record(s) were not reviewed — finalize without counting them
              </label>
            )}
            <label className="fmm-field">
              <span>Notes (optional)</span>
              <textarea rows={3} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
            </label>
            <div className="fmm-dialog__actions">
              <button type="button" className="fo-btn fo-btn--secondary" onClick={() => setFinalizing(false)}>
                Cancel
              </button>
              <button type="button" className="fo-btn fo-btn--primary" disabled={busy === "finalize" || (data.flaggedRecords > 0 && !confirmFlagged)} onClick={() => void finalize()}>
                {busy === "finalize" && <Loader2 className="fcn-spin" aria-hidden="true" />} Approve winners
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
