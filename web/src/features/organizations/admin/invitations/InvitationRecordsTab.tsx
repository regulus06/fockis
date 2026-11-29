/**
 * Invitation Records — every invited guest with their lifecycle, plus the
 * invitation links (personal, campaign, organization). Staff actions:
 * verify attendance, correct attribution, review flags, revoke, archive.
 * Each change is recorded on the invitation and in the audit log.
 */

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Archive, ArchiveRestore, CheckCircle2, Eye, Flag, History, Link2, Loader2, Mail, QrCode, RefreshCw, Search, ShieldAlert, UserCog, XCircle } from "lucide-react";

import {
  invitationsApi,
  STAGE_LABEL,
  TARGET_LABEL,
  type InvitationRecord,
  type InviteLink,
  type Options,
  type RecordDetail,
  type Stage,
  type TargetType,
} from "../../invitations/invitationsApi";
import InviteQrDialog from "../../invitations/InviteQrDialog";
import { Alert, EmptyState, Pagination, Skeleton, errorMessage } from "../../ui/orgUi";
import { Dialog, StagePill, fmtDate, toQuery, type Filters } from "./invitationParts";

const FLAG_LABEL: Record<string, string> = {
  self_referral: "Possible self-referral",
  existing_member: "Already a member",
  burst: "Many registrations from one network",
  duplicate_contact: "Duplicate contact",
};
const SOURCE_LABEL: Record<string, string> = { link: "Link", qr: "QR code", code: "Invitation code", email: "Email", staff: "Staff" };

type Can = (p: string) => boolean;

export default function InvitationRecordsTab({ organizationId, filters, options, organization, can }: { organizationId: string; filters: Filters; options: Options | null; organization: { name: string; logoUrl: string | null }; can: Can }) {
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "links" ? "links" : "records";
  const setView = (v: "records" | "links") => {
    const q = new URLSearchParams(params);
    if (v === "links") q.set("view", "links");
    else q.delete("view");
    setParams(q, { replace: true });
  };
  return (
    <section className="fmm-card">
      <div className="fmm-tabs" role="tablist" aria-label="Records or links">
        <button type="button" role="tab" aria-selected={view === "records"} className={view === "records" ? "is-on" : ""} onClick={() => setView("records")}>
          <History aria-hidden="true" /> Invitation records
        </button>
        <button type="button" role="tab" aria-selected={view === "links"} className={view === "links" ? "is-on" : ""} onClick={() => setView("links")}>
          <Link2 aria-hidden="true" /> Invitation links &amp; QR codes
        </button>
      </div>
      {view === "records" ? <Records organizationId={organizationId} filters={filters} can={can} /> : <Links organizationId={organizationId} options={options} organization={organization} can={can} />}
    </section>
  );
}

/* ================================================================= records */

function Records({ organizationId, filters, can }: { organizationId: string; filters: Filters; can: Can }) {
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "";
  const memberId = params.get("memberId") ?? "";
  const archived = params.get("archived") ?? "";
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: InvitationRecord[]; total: number; page: number; pageSize: number; showGuests: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const base = useMemo(() => toQuery(filters), [filters]);
  const key = JSON.stringify(base);

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);
  useEffect(() => setPage(1), [debounced, status, memberId, archived, key]);

  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    setError("");
    invitationsApi
      .records(organizationId, { ...base, status: status || undefined, memberId: memberId || undefined, archived: archived || undefined, search: debounced || undefined, page, pageSize: 20 }, c.signal)
      .then((d) => !c.signal.aborted && setData(d))
      .catch((e) => !c.signal.aborted && setError(errorMessage(e, "Invitation records could not be loaded.")))
      .finally(() => !c.signal.aborted && setLoading(false));
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, key, status, memberId, archived, debounced, page, reload]);

  const set = (k: string, v: string) => {
    const q = new URLSearchParams(params);
    if (v) q.set(k, v);
    else q.delete(k);
    setParams(q, { replace: true });
  };

  return (
    <>
      <div className="fmm-toolbar">
        <label className="fmm-search">
          <span className="fo-sr">Search</span>
          <Search aria-hidden="true" />
          <input type="search" placeholder={data?.showGuests === false ? "Search invitation ID…" : "Search guest name or invitation ID…"} value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <select value={status} onChange={(e) => set("status", e.target.value)} aria-label="Status">
          <option value="">All statuses</option>
          {(Object.keys(STAGE_LABEL) as Stage[]).map((s) => (
            <option key={s} value={s}>
              {STAGE_LABEL[s]}
            </option>
          ))}
          <option value="flagged">Needs review</option>
        </select>
        <select value={archived} onChange={(e) => set("archived", e.target.value)} aria-label="Archived">
          <option value="">Current records</option>
          <option value="yes">Archived only</option>
          <option value="all">All records</option>
        </select>
        {memberId && (
          <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => set("memberId", "")}>
            <XCircle aria-hidden="true" /> Clear member filter
          </button>
        )}
      </div>
      {error && (
        <div className="fmm-card--pad">
          <Alert>{error}</Alert>
        </div>
      )}
      {data && !data.showGuests && <p className="fir-note">Guest names are hidden for your role.</p>}
      {!loading && data && data.items.length === 0 ? (
        <EmptyState icon={Mail} title="No invitation records" text="Records appear when guests respond to an invitation link, code or email." />
      ) : (
        <div className="fmm-tablewrap">
          <table className="fmm-table">
            <thead>
              <tr>
                <th>Invitation ID</th>
                <th>Guest</th>
                <th>Invited by</th>
                <th>Campaign</th>
                <th>Purpose</th>
                <th>Event / service</th>
                <th>Source</th>
                <th>Registered</th>
                <th>Status</th>
                <th>Last activity</th>
                <th className="fmm-table__actions">Actions</th>
              </tr>
            </thead>
            <tbody aria-busy={loading}>
              {loading && !data
                ? Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={11}>
                        <Skeleton height={36} />
                      </td>
                    </tr>
                  ))
                : data?.items.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <code className="fir-ref">{r.reference}</code>
                        {r.flags.some((f) => !f.resolved) && (
                          <span className="fir-flag" title="Needs review">
                            <Flag aria-hidden="true" />
                            <span className="fo-sr">Needs review</span>
                          </span>
                        )}
                      </td>
                      <td>{r.guestName ?? <span className="fmm-muted">Hidden</span>}</td>
                      <td>
                        {r.inviter ? (
                          <button type="button" className="fir-linkbtn" onClick={() => set("memberId", r.inviter!.id)}>
                            {r.inviter.name}
                          </button>
                        ) : (
                          <span className="fmm-muted">Shared link</span>
                        )}
                      </td>
                      <td>{r.campaign?.name ?? "—"}</td>
                      <td>{TARGET_LABEL[r.purpose as TargetType] ?? r.purpose}</td>
                      <td>{r.event?.title ?? ([r.branch?.name, r.service].filter(Boolean).join(" · ") || "—")}</td>
                      <td>{SOURCE_LABEL[r.source] ?? r.source}</td>
                      <td>{fmtDate(r.registeredAt)}</td>
                      <td>
                        <StagePill stage={r.stage} />
                        {r.attendanceCount > 1 && <small className="fmm-person__sub">{r.attendanceCount} visits</small>}
                      </td>
                      <td>{fmtDate(r.lastActivityAt)}</td>
                      <td className="fmm-table__actions">
                        <button type="button" className="fmm-icon fmm-icon--bordered" onClick={() => setOpen(r.id)} aria-label={`Open ${r.reference}`}>
                          <Eye aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} noun="records" />}
      {open && <RecordDialog organizationId={organizationId} id={open} can={can} onClose={() => setOpen(null)} onChanged={() => setReload((n) => n + 1)} />}
    </>
  );
}

function RecordDialog({ organizationId, id, can, onClose, onChanged }: { organizationId: string; id: string; can: Can; onClose: () => void; onChanged: () => void }) {
  const [r, setR] = useState<RecordDetail | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"" | "verify" | "attribution" | "revoke">("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [online, setOnline] = useState(false);
  const [note, setNote] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [members, setMembers] = useState<{ id: string; name: string }[]>([]);
  const [memberId, setMemberId] = useState("");

  useEffect(() => {
    const c = new AbortController();
    invitationsApi
      .record(organizationId, id, c.signal)
      .then((d) => !c.signal.aborted && setR(d))
      .catch((e) => !c.signal.aborted && setError(errorMessage(e, "This invitation could not be loaded.")));
    return () => c.abort();
  }, [organizationId, id]);

  useEffect(() => {
    if (mode !== "attribution") return;
    const c = new AbortController();
    const t = window.setTimeout(() => {
      invitationsApi
        .members(organizationId, memberSearch, c.signal)
        .then((d) => !c.signal.aborted && setMembers(d.items))
        .catch(() => undefined);
    }, 250);
    return () => {
      window.clearTimeout(t);
      c.abort();
    };
  }, [mode, memberSearch, organizationId]);

  async function run(fn: () => Promise<RecordDetail>) {
    setBusy(true);
    setError("");
    try {
      setR(await fn());
      setMode("");
      setNote("");
      onChanged();
    } catch (e) {
      setError(errorMessage(e, "The change could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  const manage = can("manage_invitations");
  const review = can("manage_campaigns");
  const steps: [string, string | null][] = r
    ? [
        ["Sent", r.sentAt],
        ["Opened", r.openedAt],
        ["Accepted", r.acceptedAt],
        ["Registered", r.registeredAt],
        ["Attendance verified", r.attendedAt],
        ["Membership requested", r.membershipRequestedAt],
        ["Membership approved", r.membershipApprovedAt],
        ["Declined", r.declinedAt],
        ["Expired", r.expiredAt],
        ["Revoked", r.revokedAt],
      ]
    : [];

  return (
    <Dialog title={r ? `Invitation ${r.reference}` : "Invitation"} onClose={onClose} wide>
      {error && <Alert>{error}</Alert>}
      {!r ? (
        !error && <Skeleton height={220} />
      ) : (
        <>
          <div className="fir-detail">
            <dl className="fcx-dl">
              <dt>Guest</dt>
              <dd>{r.guestName ?? "Hidden for your role"}</dd>
              {r.guestEmail && (
                <>
                  <dt>Email</dt>
                  <dd>{r.guestEmail}</dd>
                </>
              )}
              <dt>Invited by</dt>
              <dd>{r.inviter?.name ?? "Shared link (no member)"}</dd>
              <dt>Campaign</dt>
              <dd>{r.campaign?.name ?? "—"}</dd>
              <dt>Purpose</dt>
              <dd>{TARGET_LABEL[r.purpose as TargetType] ?? r.purpose}</dd>
              {r.event && (
                <>
                  <dt>Event</dt>
                  <dd>{r.event.title}</dd>
                </>
              )}
              {(r.branch || r.service) && (
                <>
                  <dt>Location / service</dt>
                  <dd>{[r.branch?.name, r.service].filter(Boolean).join(" · ")}</dd>
                </>
              )}
              <dt>Source</dt>
              <dd>{SOURCE_LABEL[r.source] ?? r.source}</dd>
              <dt>First visit</dt>
              <dd>{r.firstTime === true ? "Yes" : r.firstTime === false ? "Returning" : "Unknown"}</dd>
              <dt>Status</dt>
              <dd>
                <StagePill stage={r.stage} /> {r.archivedAt && <span className="fmm-muted">(archived)</span>}
              </dd>
              {r.rsvp && (
                <>
                  <dt>Answer on the invitation page</dt>
                  <dd>
                    {r.rsvp.mode === "register" ? "Quick registration" : "Accepted"} · {r.rsvp.attendance === "online" ? "online" : "in person"}
                    {r.rsvp.guests > 0 && ` · +${r.rsvp.guests} ${r.rsvp.guests === 1 ? "person" : "people"}`}
                    {r.rsvp.consent ? " · agreed to be contacted" : " · no contact consent"}
                    {r.rsvp.message && <span className="fmm-muted"> — “{r.rsvp.message}”</span>}
                  </dd>
                </>
              )}
              {r.declineReason && (
                <>
                  <dt>Decline reason</dt>
                  <dd>{r.declineReason}</dd>
                </>
              )}
            </dl>
            <ol className="fir-timeline" aria-label="Lifecycle">
              {steps
                .filter(([, at]) => at)
                .map(([label, at]) => (
                  <li key={label}>
                    <strong>{label}</strong> <span>{fmtDate(at, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
                  </li>
                ))}
            </ol>
          </div>

          {r.flags.length > 0 && (
            <div className="fir-flags">
              <h3>
                <ShieldAlert aria-hidden="true" /> Review
              </h3>
              {r.flags.map((f) => (
                <div key={f.kind} className="fir-flags__row">
                  <span>
                    <strong>{FLAG_LABEL[f.kind] ?? f.kind}</strong>
                    {f.resolved ? <small> — reviewed: {f.excluded ? "does not count" : "counts"}{f.note ? ` (${f.note})` : ""}</small> : <small> — not counted until reviewed</small>}
                  </span>
                  {!f.resolved && review && !r.final && (
                    <span className="fir-wrap">
                      <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" disabled={busy} onClick={() => void run(() => invitationsApi.review(organizationId, r.id, { kind: f.kind, decision: "count" }))}>
                        Counts
                      </button>
                      <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" disabled={busy} onClick={() => void run(() => invitationsApi.review(organizationId, r.id, { kind: f.kind, decision: "exclude" }))}>
                        Does not count
                      </button>
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          <h3 className="fcx-sub">Verified attendance</h3>
          {r.attendance.length === 0 ? (
            <p className="fmm-muted">No verified attendance yet. Opening a link or registering is not attendance.</p>
          ) : (
            <ul className="fcx-history">
              {r.attendance.map((a) => (
                <li key={a.at}>
                  <strong>{fmtDate(a.at)}</strong>{" "}
                  <span>
                    {a.method === "event_checkin" ? "Ticket check-in" : "Staff confirmation"}
                    {a.online ? " · online" : ""}
                    {a.by ? ` · ${a.by}` : ""}
                    {a.note ? ` · ${a.note}` : ""}
                  </span>
                  {manage && !r.final && (
                    <button
                      type="button"
                      className="fir-linkbtn"
                      onClick={() => {
                        const reason = window.prompt("Why remove this attendance? (recorded in the audit log)");
                        if (reason) void run(() => invitationsApi.unverify(organizationId, r.id, { at: a.at, reason }));
                      }}
                    >
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {mode === "verify" && (
            <div className="fir-inline">
              <label className="fmm-field">
                <span>Attendance date</span>
                <input type="date" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} />
              </label>
              <label className="fir-check">
                <input type="checkbox" checked={online} onChange={(e) => setOnline(e.target.checked)} /> Attended online
              </label>
              <label className="fmm-field">
                <span>Note (optional)</span>
                <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Welcomed at the door by the hospitality team" />
              </label>
              <button type="button" className="fo-btn fo-btn--primary" disabled={busy} onClick={() => void run(() => invitationsApi.verify(organizationId, r.id, { date, online, note }))}>
                {busy && <Loader2 className="fcn-spin" aria-hidden="true" />} Confirm attendance
              </button>
            </div>
          )}
          {mode === "attribution" && (
            <div className="fir-inline">
              <label className="fmm-field">
                <span>Find member</span>
                <input value={memberSearch} onChange={(e) => setMemberSearch(e.target.value)} placeholder="Type a name" />
              </label>
              <label className="fmm-field">
                <span>Invited by</span>
                <select value={memberId} onChange={(e) => setMemberId(e.target.value)}>
                  <option value="">No member (shared link)</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="fmm-field">
                <span>Reason (required)</span>
                <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
              </label>
              <button type="button" className="fo-btn fo-btn--primary" disabled={busy || !note.trim()} onClick={() => void run(() => invitationsApi.attribution(organizationId, r.id, { membershipId: memberId || null, reason: note }))}>
                Save correction
              </button>
            </div>
          )}
          {mode === "revoke" && (
            <div className="fir-inline">
              <label className="fmm-field">
                <span>Reason (required)</span>
                <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
              </label>
              <button type="button" className="fo-btn fo-btn--danger" disabled={busy || !note.trim()} onClick={() => void run(() => invitationsApi.revoke(organizationId, r.id, note))}>
                Revoke invitation
              </button>
            </div>
          )}

          {manage && (
            <div className="fmm-dialog__actions fir-wrap">
              {r.final ? (
                <p className="fmm-muted">This campaign's results are final; changes are recorded as corrections on the campaign.</p>
              ) : (
                <>
                  {r.acceptedAt && !r.revokedAt && (
                    <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" onClick={() => setMode(mode === "verify" ? "" : "verify")}>
                      <CheckCircle2 aria-hidden="true" /> Verify attendance
                    </button>
                  )}
                  <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => setMode(mode === "attribution" ? "" : "attribution")}>
                    <UserCog aria-hidden="true" /> Correct attribution
                  </button>
                  {!r.revokedAt && (
                    <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => setMode(mode === "revoke" ? "" : "revoke")}>
                      <XCircle aria-hidden="true" /> Revoke
                    </button>
                  )}
                </>
              )}
              <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" disabled={busy} onClick={() => void run(() => invitationsApi.archive(organizationId, r.id, !r.archivedAt))}>
                {r.archivedAt ? <ArchiveRestore aria-hidden="true" /> : <Archive aria-hidden="true" />} {r.archivedAt ? "Restore" : "Archive"}
              </button>
            </div>
          )}

          <h3 className="fcx-sub">Activity history</h3>
          <ul className="fcx-history">
            {[...r.history].reverse().map((h, i) => (
              <li key={i}>
                <strong>{h.action.replace(/_/g, " ")}</strong>{" "}
                <span>
                  {fmtDate(h.at, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                  {h.by ? ` · ${h.by}` : ""}
                  {h.note ? ` · ${h.note}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Dialog>
  );
}

/* =================================================================== links */

function Links({ organizationId, options, organization, can }: { organizationId: string; options: Options | null; organization: { name: string; logoUrl: string | null }; can: Can }) {
  const [kind, setKind] = useState("");
  const [revoked, setRevoked] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: InviteLink[]; total: number; page: number; pageSize: number } | null>(null);
  const [error, setError] = useState("");
  const [qr, setQr] = useState<InviteLink | null>(null);
  const [create, setCreate] = useState(false);
  const [send, setSend] = useState(false);
  const [reload, setReload] = useState(0);
  const manage = can("manage_invitations");

  useEffect(() => {
    const c = new AbortController();
    invitationsApi
      .links(organizationId, { kind: kind || undefined, revoked: revoked ? "yes" : undefined, page, pageSize: 25 }, c.signal)
      .then((d) => !c.signal.aborted && setData(d))
      .catch((e) => !c.signal.aborted && setError(errorMessage(e, "Links could not be loaded.")));
    return () => c.abort();
  }, [organizationId, kind, revoked, page, reload]);

  async function revoke(l: InviteLink, regenerate: boolean) {
    const reason = window.prompt(regenerate ? "Why replace this link? The old link and QR code stop working." : "Why revoke this link? It stops working immediately.");
    if (!reason) return;
    try {
      const out = regenerate ? await invitationsApi.regenerateLink(organizationId, l.id, reason) : await invitationsApi.revokeLink(organizationId, l.id, reason);
      setReload((n) => n + 1);
      if (regenerate) setQr(out as InviteLink);
    } catch (e) {
      setError(errorMessage(e, "The link could not be changed."));
    }
  }

  return (
    <>
      <div className="fmm-toolbar">
        <select value={kind} onChange={(e) => (setKind(e.target.value), setPage(1))} aria-label="Kind">
          <option value="">All links</option>
          <option value="member">Members' personal links</option>
          <option value="campaign">Campaign links</option>
          <option value="organization">Organization links</option>
        </select>
        <label className="fir-check">
          <input type="checkbox" checked={revoked} onChange={(e) => (setRevoked(e.target.checked), setPage(1))} /> Include revoked
        </label>
        {manage && (
          <>
            <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" onClick={() => setCreate(true)}>
              <Link2 aria-hidden="true" /> Generate link
            </button>
            <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => setSend(true)}>
              <Mail aria-hidden="true" /> Email an invitation
            </button>
          </>
        )}
      </div>
      {error && (
        <div className="fmm-card--pad">
          <Alert>{error}</Alert>
        </div>
      )}
      {data && data.items.length === 0 ? (
        <EmptyState icon={Link2} title="No invitation links" text="Members create their own links in My Invitations; you can also generate one here." />
      ) : (
        <div className="fmm-tablewrap">
          <table className="fmm-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Kind</th>
                <th>Member</th>
                <th>Campaign</th>
                <th>Goes to</th>
                <th>Opens</th>
                <th>Created</th>
                <th className="fmm-table__actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {!data
                ? Array.from({ length: 4 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={8}>
                        <Skeleton height={34} />
                      </td>
                    </tr>
                  ))
                : data.items.map((l) => (
                    <tr key={l.id} className={l.revokedAt ? "fir-dim" : ""}>
                      <td>
                        <code className="fir-ref">{l.code}</code>
                      </td>
                      <td>{l.kind === "member" ? "Personal" : l.kind === "campaign" ? "Campaign" : "Organization"}</td>
                      <td>{l.member?.name ?? "—"}</td>
                      <td>{l.campaign?.name ?? "—"}</td>
                      <td>{TARGET_LABEL[l.target.type]}</td>
                      <td title="One per network per day">{l.opens}</td>
                      <td>{l.revokedAt ? `Revoked ${fmtDate(l.revokedAt)}` : fmtDate(l.createdAt)}</td>
                      <td className="fmm-table__actions">
                        {!l.revokedAt && (
                          <span className="fir-wrap">
                            <button type="button" className="fmm-icon fmm-icon--bordered" onClick={() => setQr(l)} aria-label={`QR code and link ${l.code}`}>
                              <QrCode aria-hidden="true" />
                            </button>
                            {manage && (
                              <>
                                <button type="button" className="fmm-icon fmm-icon--bordered" onClick={() => void revoke(l, true)} aria-label={`Regenerate ${l.code}`}>
                                  <RefreshCw aria-hidden="true" />
                                </button>
                                <button type="button" className="fmm-icon fmm-icon--bordered" onClick={() => void revoke(l, false)} aria-label={`Revoke ${l.code}`}>
                                  <XCircle aria-hidden="true" />
                                </button>
                              </>
                            )}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} noun="links" />}
      {qr && <InviteQrDialog link={qr} organization={organization} title="Invitation link & QR code" onClose={() => setQr(null)} />}
      {create && (
        <GenerateLinkDialog
          organizationId={organizationId}
          organization={organization}
          options={options}
          onClose={() => {
            setCreate(false);
            setReload((n) => n + 1);
          }}
        />
      )}
      {send && <SendInvitationDialog organizationId={organizationId} onClose={() => setSend(false)} />}
    </>
  );
}

/* ====================================================== generate link dialog */

export function GenerateLinkDialog({
  organizationId,
  organization,
  options,
  initialKind = "member",
  onClose,
}: {
  organizationId: string;
  organization: { name: string; logoUrl: string | null };
  options: Options | null;
  initialKind?: "member" | "campaign" | "organization";
  onClose: () => void;
}) {
  const [kind, setKind] = useState<"member" | "campaign" | "organization">(initialKind);
  const [campaigns, setCampaigns] = useState<{ id: string; name: string }[]>([]);
  const [campaignId, setCampaignId] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [members, setMembers] = useState<{ id: string; name: string }[]>([]);
  const [memberId, setMemberId] = useState("");
  const [target, setTarget] = useState<TargetType>("visitor_form");
  const [eventId, setEventId] = useState("");
  const [branchId, setBranchId] = useState("");
  const [service, setService] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState<InviteLink | null>(null);

  useEffect(() => {
    const c = new AbortController();
    invitationsApi
      .campaigns(organizationId, { status: "current" }, c.signal)
      .then((d) => !c.signal.aborted && setCampaigns(d.items.map((x) => ({ id: x.id, name: x.name }))))
      .catch(() => undefined);
    return () => c.abort();
  }, [organizationId]);

  useEffect(() => {
    if (kind !== "member") return;
    const c = new AbortController();
    const t = window.setTimeout(() => {
      invitationsApi
        .members(organizationId, memberSearch, c.signal)
        .then((d) => !c.signal.aborted && setMembers(d.items))
        .catch(() => undefined);
    }, 250);
    return () => {
      window.clearTimeout(t);
      c.abort();
    };
  }, [kind, memberSearch, organizationId]);

  const services = options?.branches.find((b) => b.id === branchId)?.services ?? Array.from(new Set((options?.branches ?? []).flatMap((b) => b.services)));

  async function create() {
    setBusy(true);
    setError("");
    try {
      const body: Record<string, unknown> = { kind, campaignId: campaignId || undefined, label };
      if (kind === "member") body.membershipId = memberId;
      if (!campaignId) body.target = { type: target, eventId: target === "event" ? eventId : undefined, branchId: branchId || undefined, service: service || undefined };
      setLink(await invitationsApi.createLink(organizationId, body));
    } catch (e) {
      setError(errorMessage(e, "The link could not be created."));
    } finally {
      setBusy(false);
    }
  }

  if (link) return <InviteQrDialog link={link} organization={organization} title="Invitation link & QR code" onClose={onClose} />;
  const ready = (kind !== "member" || memberId) && (kind !== "campaign" || campaignId) && (campaignId || target !== "event" || eventId);

  return (
    <Dialog title="Generate an invitation link" onClose={onClose}>
      <div className="fir-form">
        <label className="fmm-field">
          <span>Link for</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="member">A member (their personal link — guests are credited to them)</option>
            <option value="campaign">A campaign (shared link, posters, bulletins)</option>
            <option value="organization">The organization (shared link)</option>
          </select>
        </label>
        {kind === "member" && (
          <>
            <label className="fmm-field">
              <span>Find member</span>
              <input value={memberSearch} onChange={(e) => setMemberSearch(e.target.value)} placeholder="Type a name" />
            </label>
            <label className="fmm-field">
              <span>Member</span>
              <select value={memberId} onChange={(e) => setMemberId(e.target.value)}>
                <option value="">Choose…</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <label className="fmm-field">
          <span>Campaign {kind === "campaign" ? "" : "(optional)"}</span>
          <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
            <option value="">{kind === "campaign" ? "Choose…" : "No campaign"}</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {!campaignId && (
          <>
            <label className="fmm-field">
              <span>Guests go to</span>
              <select value={target} onChange={(e) => setTarget(e.target.value as TargetType)}>
                {(["visitor_form", "service", "event", "membership", "public_page"] as TargetType[]).map((t) => (
                  <option key={t} value={t}>
                    {TARGET_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
            {target === "event" && (
              <label className="fmm-field">
                <span>Event</span>
                <select value={eventId} onChange={(e) => setEventId(e.target.value)}>
                  <option value="">Choose…</option>
                  {(options?.events ?? []).map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {(target === "visitor_form" || target === "service") && (options?.branches.length ?? 0) > 0 && (
              <div className="fmm-form__row">
                <label className="fmm-field">
                  <span>Location</span>
                  <select value={branchId} onChange={(e) => (setBranchId(e.target.value), setService(""))}>
                    <option value="">Guest chooses</option>
                    {options!.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                {services.length > 0 && (
                  <label className="fmm-field">
                    <span>Service</span>
                    <select value={service} onChange={(e) => setService(e.target.value)}>
                      <option value="">Guest chooses</option>
                      {services.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}
          </>
        )}
        {kind !== "member" && (
          <label className="fmm-field">
            <span>Label (optional, e.g. “Lobby poster”)</span>
            <input value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} />
          </label>
        )}
        {error && <Alert>{error}</Alert>}
        <div className="fmm-dialog__actions">
          <button type="button" className="fo-btn fo-btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="fo-btn fo-btn--primary" disabled={busy || !ready} onClick={() => void create()}>
            {busy && <Loader2 className="fcn-spin" aria-hidden="true" />} Create link &amp; QR code
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export function SendInvitationDialog({ organizationId, onClose, member = false, campaigns: given }: { organizationId: string; onClose: () => void; member?: boolean; campaigns?: { id: string; name: string }[] }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [campaignId, setCampaignId] = useState("");
  const [campaigns, setCampaigns] = useState<{ id: string; name: string }[]>(given ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (given) return;
    const c = new AbortController();
    invitationsApi
      .campaigns(organizationId, { status: "active" }, c.signal)
      .then((d) => !c.signal.aborted && setCampaigns(d.items.map((x) => ({ id: x.id, name: x.name }))))
      .catch(() => undefined);
    return () => c.abort();
  }, [organizationId, given]);
  async function send() {
    setBusy(true);
    setError("");
    try {
      const body = { email, name: name || undefined, message: message || undefined, campaignId: campaignId || undefined };
      await (member ? invitationsApi.mySend(organizationId, body) : invitationsApi.send(organizationId, body));
      setDone(true);
    } catch (e) {
      setError(errorMessage(e, "The invitation could not be sent."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Email a personal invitation" onClose={onClose}>
      {done ? (
        <>
          <Alert tone="ok">Invitation sent to {email}. It counts as a confirmed invitation and appears in the records.</Alert>
          <div className="fmm-dialog__actions">
            <button type="button" className="fo-btn fo-btn--secondary" onClick={() => (setDone(false), setEmail(""), setName(""), setMessage(""))}>
              Invite someone else
            </button>
            <button type="button" className="fo-btn fo-btn--primary" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      ) : (
        <div className="fir-form">
          <p className="fmm-muted">One person at a time — sent from you, with your personal link. They can decline from the email. Up to 20 a day.</p>
          <label className="fmm-field">
            <span>Their email</span>
            <input type="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
          </label>
          <label className="fmm-field">
            <span>Their name (optional)</span>
            <input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
          </label>
          {campaigns.length > 0 && (
            <label className="fmm-field">
              <span>Campaign (optional)</span>
              <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
                <option value="">No campaign</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="fmm-field">
            <span>Personal note (optional)</span>
            <textarea rows={3} value={message} maxLength={500} onChange={(e) => setMessage(e.target.value)} />
          </label>
          {error && <Alert>{error}</Alert>}
          <div className="fmm-dialog__actions">
            <button type="button" className="fo-btn fo-btn--secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="fo-btn fo-btn--primary" disabled={busy || !/^\S+@\S+\.\S+$/.test(email)} onClick={() => void send()}>
              {busy && <Loader2 className="fcn-spin" aria-hidden="true" />} Send invitation
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
