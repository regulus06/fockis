/** Shared pieces of the Services & Schedules admin screens. */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, EllipsisVertical, Loader2, QrCode, UserCheck, X } from "lucide-react";

import { listMembers } from "../../api/membersApi";
import { PARTICIPATION_LABEL, SERVICE_LABEL, dateIn, range } from "../../schedules/scheduleFormat";
import { schedulesApi, type Occurrence, type OccurrenceDetail, type Options, type PubStatus } from "../../schedules/schedulesApi";
import { errorMessage } from "../../ui/orgUi";

export const PUB_LABEL: Record<PubStatus, string> = { draft: "Draft", scheduled: "Scheduled", published: "Published", paused: "Paused", archived: "Archived" };

export function PubPill({ status }: { status: PubStatus }) {
  return <span className={`fsa-pill fsa-pill--${status}`}>{PUB_LABEL[status]}</span>;
}

export function StatePill({ o }: { o: Pick<Occurrence, "state"> }) {
  return <span className={`fsa-pill fsa-pill--s-${o.state}`}>{o.state === "upcoming" ? "Scheduled" : SERVICE_LABEL[o.state]}</span>;
}

export function HowPill({ how, label }: { how: Occurrence["participation"]; label?: string }) {
  return <span className={`fsa-how fsa-how--${how}`}>{label || PARTICIPATION_LABEL[how]}</span>;
}

export function Switch({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`fsa-switch${on ? " is-on" : ""}`} disabled={disabled} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

/** Menu of actions (only the ones passed are shown). */
export function ActionsMenu({ items, label = "Actions" }: { items: ({ label: string; onClick?: () => void; to?: string; danger?: boolean } | null | false)[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const list = items.filter(Boolean) as { label: string; onClick?: () => void; to?: string; danger?: boolean }[];
  if (!list.length) return null;
  return (
    <div className="fsa-menu" ref={ref}>
      <button type="button" className="fsa-iconbtn" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen((x) => !x)}>
        <EllipsisVertical aria-hidden="true" />
      </button>
      {open && (
        <ul role="menu">
          {list.map((it) => (
            <li key={it.label} role="none">
              {it.to ? (
                <Link role="menuitem" to={it.to} onClick={() => setOpen(false)} className={it.danger ? "is-danger" : ""}>
                  {it.label}
                </Link>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  className={it.danger ? "is-danger" : ""}
                  onClick={() => {
                    setOpen(false);
                    it.onClick?.();
                  }}
                >
                  {it.label}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fsa-modal" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`fsa-modal__panel${wide ? " fsa-modal__panel--wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby="fsa-modal-title">
        <header>
          <h2 id="fsa-modal-title">{title}</h2>
          <button type="button" className="fsa-iconbtn" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

/**
 * One occurrence: change "this occurrence only" (cancel, reschedule,
 * postpone, restore, public note, recording) and see its registrations,
 * attendance, visitors and invited guests.
 */
export function OccurrenceDialog({ organizationId, occurrenceId, options, onClose, onChanged }: { organizationId: string; occurrenceId: string; options: Options; onClose: () => void; onChanged: () => void }) {
  const [d, setD] = useState<OccurrenceDetail | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"" | "cancel" | "reschedule" | "postpone" | "note" | "recording" | "checkin">("");
  const [f, setF] = useState({ reason: "", publicNote: "", date: "", startTime: "", endTime: "", recordingUrl: "" });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    schedulesApi
      .occurrence(organizationId, occurrenceId, c.signal)
      .then((x) => {
        if (c.signal.aborted) return;
        setD(x);
        setF((v) => ({ ...v, date: x.occurrence.localDate, startTime: x.occurrence.localStart, endTime: x.occurrence.localEnd, publicNote: x.occurrence.publicNote }));
      })
      .catch((e) => !c.signal.aborted && setErr(errorMessage(e, "Could not load this occurrence.")));
    return () => c.abort();
  }, [organizationId, occurrenceId, tick]);

  async function run(body: Record<string, unknown>) {
    setBusy(true);
    setErr("");
    try {
      await schedulesApi.editOccurrence(organizationId, occurrenceId, body);
      setMode("");
      setTick((x) => x + 1);
      onChanged();
    } catch (e) {
      setErr(errorMessage(e, "The change could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  const o = d?.occurrence;
  const past = o ? new Date(o.endsAt).getTime() < Date.now() : false;
  const fmt = options.settings.timeFormat;
  return (
    <Modal title={o ? `${o.name} · ${dateIn(o.startsAt, o.timeZone, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}` : "Occurrence"} onClose={onClose} wide>
      {!d ? (
        err ? <p className="fsa-alert">{err}</p> : <p className="fsa-loading"><Loader2 className="fsa-spin" aria-hidden="true" /> Loading…</p>
      ) : (
        <div className="fsa-occ">
          <div className="fsa-occ__top">
            <StatePill o={o!} />
            <span>{range(o!.localStart, o!.localEnd, fmt)} · {o!.timeZone.replace(/_/g, " ")}</span>
            <HowPill how={o!.participation} />
            {o!.locationName && <span>{o!.locationName}</span>}
          </div>
          {o!.cancelReason && <p className="fsa-note">Reason: {o!.cancelReason}</p>}
          {o!.publicNote && <p className="fsa-note">Public note: {o!.publicNote}</p>}
          {err && <p className="fsa-alert" role="alert">{err}</p>}

          <div className="fsa-occ__stats">
            <div><b>{o!.counts.registrations}</b><span>Registrations</span></div>
            <div><b>{o!.counts.membersPresent}</b><span>Members present</span></div>
            <div><b>{o!.counts.onlineMembers}</b><span>Online</span></div>
            <div><b>{o!.counts.visitorsPresent}</b><span>Visitors</span></div>
            <div><b>{o!.counts.invitedGuests}</b><span>Invited guests</span></div>
            <div><b>{o!.counts.invitedPresent}</b><span>Invited & verified</span></div>
          </div>

          {options.can.recurring && !past && (
            <div className="fsa-occ__actions">
              <span className="fsa-occ__scope">This occurrence only:</span>
              {o!.status !== "cancelled" && <button type="button" className="fsa-btn fsa-btn--ghost" onClick={() => setMode("reschedule")}>Move / reschedule</button>}
              {o!.status !== "cancelled" && <button type="button" className="fsa-btn fsa-btn--ghost" onClick={() => setMode("postpone")}>Postpone</button>}
              {o!.status !== "cancelled" && <button type="button" className="fsa-btn fsa-btn--danger" onClick={() => setMode("cancel")}>Cancel</button>}
              {o!.status !== "scheduled" && <button type="button" className="fsa-btn fsa-btn--ghost" disabled={busy} onClick={() => void run({ action: "restore" })}>Restore as planned</button>}
              <button type="button" className="fsa-btn fsa-btn--ghost" onClick={() => setMode("note")}>Public note</button>
              <Link className="fsa-btn fsa-btn--ghost" to={`/organizations/${encodeURIComponent(organizationId)}/admin/schedules/services/${encodeURIComponent(d.service.id)}/edit`}>Edit the series</Link>
            </div>
          )}
          {options.can.recurring && past && (
            <div className="fsa-occ__actions">
              <span className="fsa-occ__scope">Completed occurrences are kept as history.</span>
              {o!.participation !== "in_person" && <button type="button" className="fsa-btn fsa-btn--ghost" onClick={() => setMode("recording")}>Publish recording</button>}
            </div>
          )}

          {mode === "cancel" && (
            <form className="fsa-inline-form" onSubmit={(e) => { e.preventDefault(); void run({ action: "cancel", reason: f.reason, publicNote: f.publicNote }); }}>
              <label>Reason (internal and for registered people)<input value={f.reason} maxLength={300} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
              <label>Public note<input value={f.publicNote} maxLength={300} onChange={(e) => setF({ ...f, publicNote: e.target.value })} placeholder="e.g. Join us next week" /></label>
              <p className="fsa-muted">Registered participants are notified.</p>
              <button className="fsa-btn fsa-btn--danger" disabled={busy}>Cancel this occurrence</button>
            </form>
          )}
          {mode === "postpone" && (
            <form className="fsa-inline-form" onSubmit={(e) => { e.preventDefault(); void run({ action: "postpone", publicNote: f.publicNote }); }}>
              <label>Public note<input value={f.publicNote} maxLength={300} onChange={(e) => setF({ ...f, publicNote: e.target.value })} /></label>
              <button className="fsa-btn fsa-btn--primary" disabled={busy}>Postpone</button>
            </form>
          )}
          {mode === "reschedule" && (
            <form className="fsa-inline-form fsa-inline-form--row" onSubmit={(e) => { e.preventDefault(); void run({ action: "reschedule", date: f.date, startTime: f.startTime, endTime: f.endTime, publicNote: f.publicNote }); }}>
              <label>Date<input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required /></label>
              <label>Start<input type="time" value={f.startTime} onChange={(e) => setF({ ...f, startTime: e.target.value })} required /></label>
              <label>End<input type="time" value={f.endTime} onChange={(e) => setF({ ...f, endTime: e.target.value })} required /></label>
              <label className="fsa-grow">Public note<input value={f.publicNote} maxLength={300} onChange={(e) => setF({ ...f, publicNote: e.target.value })} /></label>
              <button className="fsa-btn fsa-btn--primary" disabled={busy}>Save</button>
            </form>
          )}
          {mode === "note" && (
            <form className="fsa-inline-form fsa-inline-form--row" onSubmit={(e) => { e.preventDefault(); void run({ action: "note", publicNote: f.publicNote }); }}>
              <label className="fsa-grow">Public note<input value={f.publicNote} maxLength={300} onChange={(e) => setF({ ...f, publicNote: e.target.value })} /></label>
              <button className="fsa-btn fsa-btn--primary" disabled={busy}>Save</button>
            </form>
          )}
          {mode === "recording" && (
            <form className="fsa-inline-form fsa-inline-form--row" onSubmit={(e) => { e.preventDefault(); void run({ action: "recording", recordingUrl: f.recordingUrl }); }}>
              <label className="fsa-grow">Recording link (https)<input type="url" value={f.recordingUrl} onChange={(e) => setF({ ...f, recordingUrl: e.target.value })} /></label>
              <button className="fsa-btn fsa-btn--primary" disabled={busy}>Publish</button>
            </form>
          )}

          <AttendancePanel organizationId={organizationId} detail={d} options={options} onChanged={() => { setTick((x) => x + 1); onChanged(); }} />
        </div>
      )}
    </Modal>
  );
}

/** Registrations, members present (with manual check-in), visitors (with verification) and the QR link. */
export function AttendancePanel({ organizationId, detail, options, onChanged }: { organizationId: string; detail: OccurrenceDetail; options: Options; onChanged: () => void }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const o = detail.occurrence;
  const canRecord = options.can.attendance && detail.service.attendance.enabled && detail.service.attendance.members && detail.service.attendance.manual && new Date(o.startsAt).getTime() - Date.now() < 24 * 3600_000 && o.status !== "cancelled";
  const present = new Set(detail.members.map((m) => m.memberId));

  useEffect(() => {
    if (q.trim().length < 2) {
      setFound([]);
      return;
    }
    const c = new AbortController();
    const t = window.setTimeout(() => {
      listMembers(organizationId, { search: q.trim(), pageSize: 8, status: "active" } as never, c.signal)
        .then((r) => !c.signal.aborted && setFound(r.items.map((m) => ({ id: m.id, name: m.profile?.displayName || "Member" }))))
        .catch(() => undefined);
    }, 250);
    return () => {
      c.abort();
      window.clearTimeout(t);
    };
  }, [q, organizationId]);

  async function record(id: string, type: "in_person" | "online") {
    setBusy(true);
    setMsg("");
    try {
      await schedulesApi.recordMembers(organizationId, o.id, [id], type);
      setQ("");
      onChanged();
    } catch (e) {
      setMsg(errorMessage(e, "Could not record attendance."));
    } finally {
      setBusy(false);
    }
  }
  async function verify(visitId: string) {
    setBusy(true);
    try {
      await schedulesApi.verifyVisitor(organizationId, o.id, visitId);
      setMsg("Visitor confirmed. Invitation statistics were updated where this guest was invited.");
      onChanged();
    } catch (e) {
      setMsg(errorMessage(e, "Could not confirm."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fsa-att">
      {detail.service.attendance.enabled && detail.service.attendance.qr && o.status !== "cancelled" && (
        <p className="fsa-att__qr">
          <QrCode aria-hidden="true" /> Member check-in link (print it as a QR code at the door):{" "}
          <a href={detail.checkInPath} target="_blank" rel="noopener noreferrer">
            {window.location.origin}
            {detail.checkInPath}
          </a>
        </p>
      )}
      {msg && <p className="fsa-note" role="status">{msg}</p>}
      <div className="fsa-att__cols">
        <section>
          <h3>Members present ({detail.members.length})</h3>
          {canRecord && (
            <div className="fsa-att__search">
              <input placeholder="Find a member to check in…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a member" />
              {found.length > 0 && (
                <ul>
                  {found.map((m) => (
                    <li key={m.id}>
                      <span>{m.name}</span>
                      {present.has(m.id) ? (
                        <span className="fsa-muted"><CheckCircle2 aria-hidden="true" className="fsa-ico" /> Present</span>
                      ) : (
                        <>
                          <button type="button" className="fsa-btn fsa-btn--sm" disabled={busy} onClick={() => void record(m.id, "in_person")}>In person</button>
                          {detail.service.attendance.online && <button type="button" className="fsa-btn fsa-btn--sm fsa-btn--ghost" disabled={busy} onClick={() => void record(m.id, "online")}>Online</button>}
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <ul className="fsa-att__list">
            {detail.members.map((m) => (
              <li key={m.memberId}>
                <UserCheck aria-hidden="true" /> {m.name}
                <small>{m.type === "online" ? "Online" : "In person"}{m.manual ? " · recorded by staff" : " · self check-in"}{m.late && detail.service.attendance.lateTracking ? " · late" : ""}</small>
              </li>
            ))}
            {!detail.members.length && <li className="fsa-muted">No member check-ins yet.</li>}
          </ul>
        </section>
        <section>
          <h3>Visitors ({detail.visitors.length})</h3>
          <ul className="fsa-att__list">
            {detail.visitors.map((v) => (
              <li key={v.visitId}>
                {v.name}
                <small>{v.firstTime ? "First visit" : v.firstTime === false ? "Returning" : ""}{v.guests ? ` · +${v.guests}` : ""} · {v.reference}</small>
                {options.can.attendance && <button type="button" className="fsa-btn fsa-btn--sm fsa-btn--ghost" disabled={busy} onClick={() => void verify(v.visitId)}>Confirm attended</button>}
              </li>
            ))}
            {!detail.visitors.length && <li className="fsa-muted">No visitor registered “I’m visiting” for this occurrence.</li>}
          </ul>
          <h3>Registrations ({detail.registrations.reduce((a, r) => a + r.people, 0)})</h3>
          <ul className="fsa-att__list">
            {detail.registrations.map((r, i) => (
              <li key={i}>
                {r.name}
                <small>{r.kind === "member" ? "Member" : `Guest${r.people > 1 ? ` · ${r.people} people` : ""}`}</small>
              </li>
            ))}
            {!detail.registrations.length && <li className="fsa-muted">{options.can.registrations ? "No registrations." : "You can see the number of registrations only."}</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
