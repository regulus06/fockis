/**
 * MyAttendancePage — /organizations/:organizationId/my-attendance
 *
 * A member's own attendance: sessions open now (submit presence when the
 * organization allows it), upcoming sessions, history with arrival times,
 * correction requests and trusted devices. Everything comes from the server.
 */

import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { CalendarClock, CheckCircle2, ClipboardCheck, Clock, History, Loader2, MessageSquareWarning, Smartphone, Trash2 } from "lucide-react";

import { ChurchAuthError } from "../api/organizationApi";
import { getOrganization } from "../api/organizationsApi";
import { membersApi, type MyMembershipResponse } from "../api/membersApi";
import type { Organization } from "../types/organization.types";
import OrgAppShell from "../ui/OrgAppShell";
import { Alert, errorMessage } from "../ui/orgUi";
import { checkinApi, type MyAttendance } from "./checkinApi";
import { fmtDate, fmtTime } from "./checkinText";
import "../admin/schedules/schedulesAdmin.scss";
import "./checkinAdmin.scss";

const STATUS_LABEL: Record<string, string> = { present: "Present", late: "Late", excused: "Excused", absent: "Absent", not_yet: "Not checked in", pending_review: "Waiting for confirmation" };

export default function MyAttendancePage(): React.JSX.Element {
  const { organizationId = "" } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const [org, setOrg] = useState<Organization | null>(null);
  const [me, setMe] = useState<MyMembershipResponse | null>(null);
  const [data, setData] = useState<MyAttendance | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [tick, setTick] = useState(0);
  const [form, setForm] = useState<{ occurrenceId: string; requested: string; arrivalTime: string; note: string } | null>(null);
  const reload = useCallback(() => setTick((x) => x + 1), []);

  useEffect(() => {
    getOrganization(organizationId).then(setOrg).catch(() => undefined);
    membersApi.getMyMembership(organizationId).then((m) => setMe(m ?? null)).catch(() => undefined);
  }, [organizationId]);

  useEffect(() => {
    const c = new AbortController();
    checkinApi
      .mine(organizationId, c.signal)
      .then((d) => !c.signal.aborted && setData(d))
      .catch((e) => {
        if (c.signal.aborted) return;
        if (e instanceof ChurchAuthError) navigate(`/login?returnTo=${encodeURIComponent(`/organizations/${organizationId}/my-attendance`)}`, { replace: true });
        else setErr(errorMessage(e, "My Attendance could not be loaded."));
      });
    return () => c.abort();
  }, [organizationId, tick, navigate]);

  async function run(key: string, f: () => Promise<unknown>, ok: string) {
    setBusy(key);
    setMsg("");
    setErr("");
    try {
      await f();
      setMsg(ok);
      reload();
    } catch (e) {
      setErr(errorMessage(e, "That did not work."));
    } finally {
      setBusy("");
    }
  }

  const shellOrg = org ? { id: organizationId, name: org.name, organizationType: org.organizationType ?? null, logoUrl: org.logoUrl } : null;
  const tz = data?.timeZone ?? "UTC";

  return (
    <OrgAppShell variant="member" organization={shellOrg} viewer={me ? { name: me.profile?.displayName ?? "", avatarUrl: me.profile?.avatarUrl, memberId: me.id, isAdmin: Boolean(me.isOwner || me.isAdmin) } : undefined}>
      <div className="fsa fck">
        <header className="fsa-hero">
          <div className="fsa-hero__icon" aria-hidden="true">
            <ClipboardCheck />
          </div>
          <div className="fsa-hero__text">
            <h1>My Attendance</h1>
            <p>Your check-ins, upcoming sessions and correction requests{data ? ` at ${data.organization.name}` : ""}.</p>
          </div>
          <div className="fsa-hero__actions">
            <Link to={`/organizations/${encodeURIComponent(organizationId)}/attendance`} className="fsa-btn fsa-btn--outline-light">
              Ministry attendance
            </Link>
          </div>
        </header>
        {err && <Alert>{err}</Alert>}
        {msg && <p className="fsa-ok">{msg}</p>}
        {!data && !err && (
          <p className="fsa-loading">
            <Loader2 className="fsa-spin" aria-hidden="true" /> Loading…
          </p>
        )}
        {data && (
          <>
            <div className="fsa-stats">
              {(
                [
                  ["Present", data.stats.present, "green"],
                  ["Late", data.stats.late, "gold"],
                  ["Excused", data.stats.excused, "blue"],
                  ["Absent (recorded)", data.stats.absent, "purple"],
                ] as const
              ).map(([l, v, tone]) => (
                <div key={l} className={`fsa-stat fsa-stat--${tone}`}>
                  <span className="fsa-stat__icon" aria-hidden="true">
                    <CheckCircle2 />
                  </span>
                  <div>
                    <b>{v}</b>
                    <strong>{l}</strong>
                    <small>All recorded check-ins</small>
                  </div>
                </div>
              ))}
            </div>

            {data.openNow.length > 0 && (
              <section className="fsa-card">
                <header className="fsa-card__head">
                  <h2>
                    <Clock aria-hidden="true" /> Open now
                  </h2>
                </header>
                <ul className="fck-list">
                  {data.openNow.map((s) => (
                    <li key={s.id}>
                      <div>
                        <b>{s.name}</b>
                        <span className="fsa-muted">
                          {fmtTime(s.startsAt, tz)} – {fmtTime(s.endsAt, tz)} · closes {fmtTime(s.closesAt, tz)}
                        </span>
                      </div>
                      {s.checkedIn ? (
                        <span className="fsa-pill fsa-pill--published">Checked in</span>
                      ) : data.selfService && s.selfService ? (
                        <div className="fsa-inline">
                          {s.qr && (
                            <button type="button" className="fsa-btn fsa-btn--primary fsa-btn--sm" disabled={busy === s.id} onClick={() => void run(s.id, () => checkinApi.selfSubmit(organizationId, { occurrenceId: s.id }), "Presence submitted successfully. Thank you for attending!")}>
                              Submit Presence
                            </button>
                          )}
                          {s.participation !== "in_person" && (
                            <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" disabled={busy === s.id} onClick={() => void run(s.id, () => checkinApi.selfSubmit(organizationId, { occurrenceId: s.id, type: "online" }), "Online attendance recorded. Thank you!")}>
                              I'm attending online
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="fsa-muted">Scan the QR code at the entrance</span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <div className="fsa-two">
              <section className="fsa-card">
                <header className="fsa-card__head">
                  <h2>
                    <CalendarClock aria-hidden="true" /> Upcoming
                  </h2>
                </header>
                {data.upcoming.length === 0 ? (
                  <p className="fsa-muted">No upcoming session in the next two weeks.</p>
                ) : (
                  <ul className="fck-list">
                    {data.upcoming.map((s) => (
                      <li key={s.id}>
                        <div>
                          <b>{s.name}</b>
                          <span className="fsa-muted">
                            {fmtDate(s.startsAt, tz, { dateFormat: "short", language: "en" })} · {fmtTime(s.startsAt, tz)} · check-in opens {fmtTime(s.opensAt, tz)}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="fsa-card">
                <header className="fsa-card__head">
                  <h2>
                    <MessageSquareWarning aria-hidden="true" /> Corrections
                  </h2>
                  {!form && data.recent.length > 0 && (
                    <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" onClick={() => setForm({ occurrenceId: data.recent[0].occurrenceId, requested: "present", arrivalTime: "", note: "" })}>
                      Request a correction
                    </button>
                  )}
                </header>
                {form && (
                  <form
                    className="fck-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void run("corr", () => checkinApi.requestCorrection(organizationId, form), "Your request was sent to the administrators.").then(() => setForm(null));
                    }}
                  >
                    <label className="fsa-field">
                      <span>Session</span>
                      <select value={form.occurrenceId} onChange={(e) => setForm({ ...form, occurrenceId: e.target.value })}>
                        {data.recent.map((r) => (
                          <option key={r.occurrenceId} value={r.occurrenceId}>
                            {r.date} · {r.name} — {STATUS_LABEL[r.status] ?? r.status}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="fsa-field">
                      <span>Mark me as</span>
                      <select value={form.requested} onChange={(e) => setForm({ ...form, requested: e.target.value })}>
                        <option value="present">Present</option>
                        <option value="late">Late</option>
                        <option value="excused">Excused</option>
                      </select>
                    </label>
                    {form.requested !== "excused" && (
                      <label className="fsa-field">
                        <span>Arrival time (optional)</span>
                        <input type="time" value={form.arrivalTime} onChange={(e) => setForm({ ...form, arrivalTime: e.target.value })} />
                      </label>
                    )}
                    <label className="fsa-field">
                      <span>What happened?</span>
                      <textarea required minLength={3} maxLength={500} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
                    </label>
                    <div className="fsa-inline">
                      <button type="submit" className="fsa-btn fsa-btn--primary" disabled={busy === "corr"}>
                        Send request
                      </button>
                      <button type="button" className="fsa-btn fsa-btn--ghost" onClick={() => setForm(null)}>
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
                {data.corrections.length === 0 ? (
                  !form && <p className="fsa-muted">No correction requests.</p>
                ) : (
                  <ul className="fck-list">
                    {data.corrections.map((x) => (
                      <li key={x.id}>
                        <div>
                          <b>{x.session || "Session"}</b>
                          <span className="fsa-muted">
                            Asked: {x.requested}
                            {x.arrivalTime ? ` at ${x.arrivalTime}` : ""} · {x.note}
                            {x.reviewNote ? ` · Reply: ${x.reviewNote}` : ""}
                          </span>
                        </div>
                        <div className="fsa-inline">
                          <span className={`fck-status fck-status--${x.status}`}>{x.status}</span>
                          {x.status === "pending" && (
                            <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" onClick={() => void run(x.id, () => checkinApi.cancelCorrection(organizationId, x.id), "Request cancelled.")}>
                              Cancel
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            <section className="fsa-card">
              <header className="fsa-card__head">
                <h2>
                  <History aria-hidden="true" /> History
                </h2>
              </header>
              {data.history.length === 0 ? (
                <p className="fsa-muted">No attendance recorded yet.</p>
              ) : (
                <div className="fsa-tablewrap">
                  <table className="fsa-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Session</th>
                        <th>Status</th>
                        <th>Arrival</th>
                        <th>How</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.history.map((h) => (
                        <tr key={h.id}>
                          <td>{h.date}</td>
                          <td>{h.name}</td>
                          <td>
                            <span className={`fck-status fck-status--${h.status}`}>{STATUS_LABEL[h.status] ?? h.status}</span>
                            {h.lateMinutes > 0 && <small className="fsa-muted"> {h.lateMinutes} min</small>}
                          </td>
                          <td>{h.arrival ? fmtTime(h.arrival, tz) : "—"}</td>
                          <td className="fsa-muted">{h.type === "online" ? "online" : h.method.replace("_", " ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {data.devices.length > 0 && (
              <section className="fsa-card">
                <header className="fsa-card__head">
                  <h2>
                    <Smartphone aria-hidden="true" /> Trusted devices
                  </h2>
                </header>
                <p className="fsa-muted">These devices check you in without a code. Remove any device you no longer use.</p>
                <ul className="fck-list">
                  {data.devices.map((d) => (
                    <li key={d.id}>
                      <div>
                        <b>{d.label}</b>
                        <span className="fsa-muted">
                          Last used {d.lastUsedAt ? new Date(d.lastUsedAt).toLocaleString() : "—"} · expires {d.expiresAt ? new Date(d.expiresAt).toLocaleDateString() : "—"}
                        </span>
                      </div>
                      <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" onClick={() => void run(d.id, () => checkinApi.revokeDevice(organizationId, d.id), "Device removed.")}>
                        <Trash2 aria-hidden="true" /> Remove
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </OrgAppShell>
  );
}
