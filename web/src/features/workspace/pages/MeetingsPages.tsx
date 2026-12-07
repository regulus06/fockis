/**
 * MeetingsPages.tsx — My Meetings (filters, search, pagination) and the
 * meeting detail page: summary, notes, actions, next meeting, every
 * automatic step with its real status (and Retry where it failed), emails,
 * reminders, tasks and history. Reschedule, cancel and schedule-follow-up
 * go through the server workflow.
 */

import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Archive, CalendarClock, CalendarPlus, CheckCircle2, Download, ExternalLink, Pencil, Plus, RotateCw, Search, Users, Video, XCircle } from "lucide-react";

import { Empty, FeatureGate, PageHead, StatusBadge, useWs } from "../WorkspaceLayout";
import { Confirm, Field, Modal, Section } from "../wsParts";
import { METHOD_LABEL, browserZone, fmtDate, fmtInZone, fmtTime, fmtWhen, wsApi, wsError, type Lean, type MeetingRow } from "../wsApi";

const FILTERS: [string, string][] = [
  ["", "All"],
  ["upcoming", "Upcoming"],
  ["completed", "Completed"],
  ["pending_follow_up", "Pending follow-up"],
  ["no_follow_up", "No follow-up"],
  ["online", "Online"],
  ["in_person", "In person"],
  ["phone", "Phone"],
  ["cancelled", "Cancelled"],
];

const FOLLOW: Record<string, string> = { yes: "Scheduled", no: "None", waiting: "Waiting", later: "Decide later" };

export function MeetingsListPage({ archived = false }: { archived?: boolean }): React.JSX.Element {
  const { can } = useWs();
  const [params, setParams] = useSearchParams();
  const filter = archived ? "archived" : (params.get("filter") ?? "");
  const [q, setQ] = useState(params.get("q") ?? "");
  const page = Number(params.get("page") || 1);
  const [data, setData] = useState<{ items: MeetingRow[]; total: number; pages: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    wsApi
      .meetings({ filter, q: params.get("q") ?? "", page })
      .then(setData)
      .catch((e) => setError(wsError(e).message));
  }, [filter, params, page]);
  useEffect(load, [load]);

  const exportCsv = async () => {
    try {
      const rows = await wsApi.exportMeetings();
      const cols = rows.length ? Object.keys(rows[0]) : [];
      const cell = (v: unknown) => {
        const t = String(v ?? "");
        const safe = /^[=+\-@]/.test(t) ? `'${t}` : t;
        return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
      };
      const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      a.download = "my-meetings.csv";
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      setError(wsError(e).message);
    }
  };

  return (
    <FeatureGate feature="meetings">
      <PageHead
        icon={archived ? Archive : Users}
        title={archived ? "Archive" : "My Meetings"}
        sub={archived ? "Archived meeting records. Restore any of them at any time." : "Every meeting record and appointment, with its emails and follow-up."}
        actions={
          !archived && (
            <>
              <button type="button" className="wsx-btn" onClick={() => void exportCsv()}>
                <Download /> Export
              </button>
              {can("meetings") && (
                <Link className="wsx-btn wsx-btn--primary" to="/workspace/meetings/new">
                  <Plus /> New Meeting Record
                </Link>
              )}
            </>
          )
        }
      />
      {!archived && (
        <div className="wsx-tabs" role="tablist" aria-label="Filter meetings">
          {FILTERS.map(([k, v]) => (
            <button key={k} type="button" role="tab" aria-selected={filter === k} className={filter === k ? "is-on" : ""} onClick={() => setParams((p) => (k ? (p.set("filter", k), p.delete("page"), p) : (p.delete("filter"), p.delete("page"), p)))}>
              {v}
            </button>
          ))}
        </div>
      )}
      <form
        className="wsx-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          setParams((p) => (q ? p.set("q", q) : p.delete("q"), p.delete("page"), p));
        }}
      >
        <span className="wsx-iconinput wsx-grow">
          <Search aria-hidden="true" />
          <input className="wsx-input" placeholder="Search by person, reason or outcome" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search meetings" />
        </span>
        <button type="submit" className="wsx-btn">
          Search
        </button>
      </form>
      {error && <div className="wsx-toast wsx-toast--error">{error}</div>}
      <div className="wsx-card">
        {!data ? (
          <div className="wsx-loading">Loading…</div>
        ) : !data.items.length ? (
          <Empty title={archived ? "Nothing archived" : "No meetings yet"} text={archived ? undefined : "Record your first meeting — the contact, thank you email and follow-up are handled for you."} action={!archived && can("meetings") ? <Link className="wsx-btn wsx-btn--primary" to="/workspace/meetings/new">New Meeting Record</Link> : undefined} />
        ) : (
          <div className="wsx-tablewrap">
            <table className="wsx-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Person</th>
                  <th>Reason</th>
                  <th>Method</th>
                  <th>Outcome</th>
                  <th>Follow-up</th>
                  <th>Email</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.items.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <Link to={`/workspace/meetings/${m.id}`}>
                        <b>{fmtDate(m.startsAt)}</b>
                      </Link>
                      <small style={{ display: "block", color: "#55627f" }}>{fmtTime(m.startsAt)}</small>
                    </td>
                    <td>
                      {m.contactId ? <Link to={`/workspace/contacts/${m.contactId}`}>{m.contactName}</Link> : m.contactName}
                      {m.participants > 1 && <small> +{m.participants - 1}</small>}
                    </td>
                    <td>{m.reason || "—"}</td>
                    <td>{METHOD_LABEL[m.method] ?? m.method}</td>
                    <td>{m.outcome || "—"}</td>
                    <td>{FOLLOW[m.followUp] ?? "—"}</td>
                    <td>{m.emailStatus && m.emailStatus !== "none" ? <StatusBadge status={m.emailStatus} /> : "—"}</td>
                    <td>
                      <StatusBadge status={m.status} />
                    </td>
                    <td className="wsx-actions">
                      {m.joinLink && (
                        <a className="wsx-btn wsx-btn--sm" href={m.joinLink} target="_blank" rel="noopener noreferrer">
                          <Video /> Join
                        </a>
                      )}
                      {archived && (
                        <button
                          type="button"
                          className="wsx-btn wsx-btn--sm"
                          onClick={async () => {
                            try {
                              await wsApi.updateMeeting(m.id, { archived: false });
                              load();
                            } catch (e) {
                              setError(wsError(e).message);
                            }
                          }}
                        >
                          Restore
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="wsx-pager">
              <span>
                {data.total} meeting{data.total === 1 ? "" : "s"}
              </span>
              <button type="button" className="wsx-btn wsx-btn--sm" disabled={page <= 1} onClick={() => setParams((p) => (p.set("page", String(page - 1)), p))}>
                Previous
              </button>
              <span>
                Page {page} of {data.pages}
              </span>
              <button type="button" className="wsx-btn wsx-btn--sm" disabled={page >= data.pages} onClick={() => setParams((p) => (p.set("page", String(page + 1)), p))}>
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </FeatureGate>
  );
}

/* ================================================================ detail */

const OP_LABEL: Record<string, string> = {
  contact: "Contact",
  meeting_record: "Meeting record",
  task: "Task",
  consent: "Email permission",
  fockis_meeting: "Fockis Meeting",
  next_meeting: "Next meeting",
  follow_up: "Next meeting",
  thank_you_email: "Thank you email",
  thank_you_confirmation_email: "Thank you + confirmation email",
  confirmation_email: "Confirmation email",
  rescheduling_email: "Reschedule email",
  cancellation_email: "Cancellation email",
  reminder: "Reminder",
  free_activity: "Free activity",
};
const RETRYABLE = ["fockis_meeting", "confirmation_email", "thank_you_email"];

export function MeetingDetailPage(): React.JSX.Element {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { can } = useWs();
  const [d, setD] = useState<Lean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(params.get("saved") ? "Meeting record saved." : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [dialog, setDialog] = useState<"reschedule" | "cancel" | "followup" | "notes" | null>(null);

  const load = useCallback(() => {
    wsApi
      .meeting(id)
      .then(setD)
      .catch((e) => setError(wsError(e).message));
  }, [id]);
  useEffect(load, [load]);

  const retry = async (mid: string, op: string) => {
    setBusy(op);
    try {
      await wsApi.retry(mid, op);
      setNote("Retried. The result is shown below.");
      load();
    } catch (e) {
      setError(wsError(e).message);
    } finally {
      setBusy(null);
    }
  };

  if (error && !d) return <div className="wsx-toast wsx-toast--error">{error}</div>;
  if (!d) return <div className="wsx-loading">Loading…</div>;
  const m = d.meeting;
  const next = d.nextMeeting;
  const target = next ?? (m.kind === "appointment" ? m : null);
  const ops: Lean[] = m.ops ?? [];

  return (
    <div>
      <PageHead
        icon={Users}
        title={m.title}
        sub={`${fmtDate(m.startsAt, { weekday: "long", month: "long", day: "numeric", year: "numeric" })} at ${fmtTime(m.startsAt)} · ${METHOD_LABEL[m.method] ?? m.method}`}
        actions={
          <>
            {m.joinLink && (
              <a className="wsx-btn wsx-btn--primary" href={m.joinLink} target="_blank" rel="noopener noreferrer">
                <Video /> Join Fockis Meeting
              </a>
            )}
            {m.status === "scheduled" && can("meetings") && (
              <>
                <button type="button" className="wsx-btn" onClick={() => setDialog("reschedule")}>
                  <CalendarClock /> Reschedule
                </button>
                <button type="button" className="wsx-btn wsx-btn--danger" onClick={() => setDialog("cancel")}>
                  <XCircle /> Cancel
                </button>
              </>
            )}
            {!m.nextMeetingId && m.status !== "cancelled" && can("meetings") && (
              <button type="button" className="wsx-btn" onClick={() => setDialog("followup")}>
                <CalendarPlus /> Schedule follow-up
              </button>
            )}
            <button
              type="button"
              className="wsx-btn wsx-btn--ghost"
              onClick={async () => {
                try {
                  await wsApi.updateMeeting(m.id, { archived: !m.archived });
                  m.archived ? load() : navigate("/workspace/meetings");
                } catch (e) {
                  setError(wsError(e).message);
                }
              }}
            >
              <Archive /> {m.archived ? "Restore" : "Archive"}
            </button>
          </>
        }
      />
      {note && <div className="wsx-toast wsx-toast--ok" style={{ marginBottom: 10 }}>{note}</div>}
      {error && <div className="wsx-toast wsx-toast--error" role="alert" style={{ marginBottom: 10 }}>{error}</div>}
      {d.duplicate && <div className="wsx-toast wsx-toast--info">This meeting was already saved — nothing was duplicated.</div>}

      <div className="wsx-cols">
        <div>
          <Section icon={Users} title="Meeting Summary">
            <dl className="wsx-kv">
              <dt>People</dt>
              <dd>
                {(m.participantList ?? []).map((p: Lean, i: number) => (
                  <div key={i}>
                    {p.contactId ? <Link to={`/workspace/contacts/${p.contactId}`}>{p.name}</Link> : p.name} {p.email && <small style={{ color: "#55627f" }}>· {p.email}</small>}{" "}
                    {p.contactStatus === "saved" && <span className="wsx-badge wsx-badge--blue">New contact</span>}
                  </div>
                ))}
              </dd>
              <dt>Status</dt>
              <dd>
                <StatusBadge status={m.status} />
              </dd>
              <dt>When</dt>
              <dd>{fmtInZone(m.startsAt, m.timezone)}</dd>
              <dt>Duration</dt>
              <dd>
                {m.durationMin} min · {m.timezone}
              </dd>
              {m.location && (
                <>
                  <dt>Location</dt>
                  <dd>{m.location}</dd>
                </>
              )}
              {m.externalLink && (
                <>
                  <dt>Link</dt>
                  <dd>
                    <a href={m.externalLink} target="_blank" rel="noopener noreferrer">
                      {m.externalLink} <ExternalLink style={{ width: 13, height: 13 }} />
                    </a>
                  </dd>
                </>
              )}
              <dt>Reason</dt>
              <dd>{m.reason || "—"}</dd>
              <dt>Outcome</dt>
              <dd>{m.outcome || "—"}</dd>
              <dt>Follow-up</dt>
              <dd>{FOLLOW[m.followUp] ?? "—"}</dd>
              {d.parent && (
                <>
                  <dt>Follows</dt>
                  <dd>
                    <Link to={`/workspace/meetings/${d.parent.id}`}>{d.parent.title}</Link> ({fmtDate(d.parent.startsAt)})
                  </dd>
                </>
              )}
            </dl>
          </Section>

          <Section
            icon={Pencil}
            title="Notes"
            extra={
              can("meetings") && (
                <button type="button" className="wsx-btn wsx-btn--sm" onClick={() => setDialog("notes")}>
                  <Pencil /> Edit
                </button>
              )
            }
          >
            {m.notes || m.agreements || m.decisions || m.observations ? (
              <dl className="wsx-kv">
                {m.notes && (
                  <>
                    <dt>Notes</dt>
                    <dd style={{ whiteSpace: "pre-wrap" }}>{m.notes}</dd>
                  </>
                )}
                {m.agreements && (
                  <>
                    <dt>Agreements</dt>
                    <dd style={{ whiteSpace: "pre-wrap" }}>{m.agreements}</dd>
                  </>
                )}
                {m.decisions && (
                  <>
                    <dt>Decisions</dt>
                    <dd style={{ whiteSpace: "pre-wrap" }}>{m.decisions}</dd>
                  </>
                )}
                {m.observations && (
                  <>
                    <dt>Observations</dt>
                    <dd style={{ whiteSpace: "pre-wrap" }}>{m.observations}</dd>
                  </>
                )}
              </dl>
            ) : (
              <p style={{ margin: 0, color: "#55627f" }}>No notes.</p>
            )}
          </Section>

          <Section icon={CheckCircle2} title="Actions & Tasks">
            {(m.actions ?? []).length ? (
              <ul className="wsx-list">
                {m.actions.map((a: Lean) => {
                  const t = (d.tasks as Lean[]).find((x) => x.id === a.taskId);
                  return (
                    <li key={a.key}>
                      <div className="wsx-list__main">
                        <b>{a.label}</b>
                        {t && <small>Task · due {t.dueAt ? fmtDate(t.dueAt) : "no date"}</small>}
                      </div>
                      {t && <StatusBadge status={t.status} />}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p style={{ margin: 0, color: "#55627f" }}>No actions.</p>
            )}
          </Section>
        </div>

        <div>
          {target && (
            <Section icon={CalendarPlus} title={next ? "Next Meeting" : "Appointment"}>
              <dl className="wsx-kv">
                <dt>When</dt>
                <dd>
                  {next ? <Link to={`/workspace/meetings/${next.id}`}>{fmtInZone(next.startsAt, next.timezone)}</Link> : fmtInZone(target.startsAt, target.timezone)}
                </dd>
                <dt>Method</dt>
                <dd>{METHOD_LABEL[target.method] ?? target.method}</dd>
                <dt>Status</dt>
                <dd>
                  <StatusBadge status={target.status} />
                </dd>
                {target.method === "fockis_meeting" && (
                  <>
                    <dt>Fockis Meeting</dt>
                    <dd>
                      {target.joinLink ? (
                        <span className="wsx-joinlink">
                          <a href={target.joinLink} target="_blank" rel="noopener noreferrer">
                            {target.joinLink}
                          </a>
                          <button type="button" className="wsx-btn wsx-btn--sm" onClick={() => void navigator.clipboard?.writeText(target.joinLink ?? "").then(() => setCopied(true), () => undefined)}>
                            {copied ? "Copied" : "Copy Link"}
                          </button>
                        </span>
                      ) : target.status === "scheduled" ? (
                        <>
                          Not created yet{" "}
                          <button type="button" className="wsx-btn wsx-btn--sm" disabled={busy === "fockis_meeting"} onClick={() => void retry(target.id, "fockis_meeting")}>
                            <RotateCw /> Create now
                          </button>
                        </>
                      ) : (
                        "—"
                      )}
                    </dd>
                    {target.capacity && (
                      <>
                        <dt>Participants</dt>
                        <dd>
                          {target.capacity.maxParticipants === null ? "No limit set" : `Up to ${target.capacity.maxParticipants} (host included)`}
                          {target.capacity.maxParticipants !== null && target.capacity.connected > 0 ? ` · ${target.capacity.connected} connected, ${target.capacity.available} available` : ""}
                          {target.fockisMeetingId && target.status === "scheduled" && (
                            <>
                              {" "}
                              <Link to={`/meetings/${target.fockisMeetingId}/edit`}>Change</Link>
                            </>
                          )}
                        </dd>
                      </>
                    )}
                  </>
                )}
              </dl>
            </Section>
          )}

          <Section icon={CheckCircle2} title="Automatic Steps">
            {ops.length ? (
              <ul className="wsx-list">
                {ops.map((op, i) => (
                  <li key={i}>
                    <div className="wsx-list__main">
                      <b>{OP_LABEL[op.op] ?? op.op.replace(/_/g, " ")}</b>
                      <small>
                        {op.detail}
                        {op.at ? ` · ${fmtWhen(op.at)}` : ""}
                      </small>
                    </div>
                    <StatusBadge status={op.status} />
                    {op.status === "failed" && RETRYABLE.includes(op.op) && can("meetings") && (
                      <button type="button" className="wsx-btn wsx-btn--sm" disabled={busy === op.op} onClick={() => void retry(m.id, op.op)}>
                        <RotateCw /> Retry
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p style={{ margin: 0, color: "#55627f" }}>No automatic steps for this record.</p>
            )}
          </Section>

          <Section icon={CheckCircle2} title="Emails">
            {(d.emails as Lean[]).length ? (
              <ul className="wsx-list">
                {(d.emails as Lean[]).map((e) => (
                  <li key={e.id}>
                    <div className="wsx-list__main">
                      <Link to={`/workspace/emails/${e.id}`}>{e.subject}</Link>
                      <small>
                        To {e.toName || e.to} · {e.sentAt ? `sent ${fmtWhen(e.sentAt)}` : e.sendAt ? `planned ${fmtWhen(e.sendAt)}` : ""}
                        {e.lastError ? ` · ${e.lastError}` : e.statusReason ? ` · ${e.statusReason}` : ""}
                      </small>
                    </div>
                    <StatusBadge status={e.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <p style={{ margin: 0, color: "#55627f" }}>No emails.</p>
            )}
          </Section>

          <Section icon={CheckCircle2} title="Reminders">
            {(d.reminders as Lean[]).length ? (
              <ul className="wsx-list">
                {(d.reminders as Lean[]).map((r) => (
                  <li key={r.id}>
                    <div className="wsx-list__main">
                      <b>{r.title}</b>
                      <small>
                        {fmtWhen(r.fireAt)} · to {r.recipients === "me" ? "me" : r.recipients}
                      </small>
                    </div>
                    <StatusBadge status={r.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <p style={{ margin: 0, color: "#55627f" }}>No reminders.</p>
            )}
          </Section>

          <Section icon={CheckCircle2} title="History">
            <ul className="wsx-list">
              {(d.activity as Lean[]).map((a, i) => (
                <li key={i}>
                  <div className="wsx-list__main">
                    <b style={{ textTransform: "capitalize" }}>{String(a.action).replace(/_/g, " ")}</b>
                    <small>
                      {a.detail} · {fmtWhen(a.at)}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>

      {dialog === "reschedule" && target && <RescheduleDialog meeting={target} onClose={() => setDialog(null)} onDone={(t) => { setDialog(null); setNote(t); load(); }} />}
      {dialog === "cancel" && target && (
        <CancelDialog meeting={target} onClose={() => setDialog(null)} onDone={(t) => { setDialog(null); setNote(t); load(); }} />
      )}
      {dialog === "followup" && <FollowUpDialog meeting={m} onClose={() => setDialog(null)} onDone={(nid) => { setDialog(null); navigate(`/workspace/meetings/${nid}?saved=1`); }} />}
      {dialog === "notes" && <NotesDialog meeting={m} onClose={() => setDialog(null)} onDone={() => { setDialog(null); setNote("Notes saved."); load(); }} />}
    </div>
  );
}

function RescheduleDialog({ meeting, onClose, onDone }: { meeting: Lean; onClose: () => void; onDone: (t: string) => void }) {
  const start = new Date(meeting.startsAt);
  const pad = (n: number) => String(n).padStart(2, "0");
  const [date, setDate] = useState(`${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`);
  const [time, setTime] = useState(`${pad(start.getHours())}:${pad(start.getMinutes())}`);
  const [dur, setDur] = useState<number>(meeting.durationMin);
  const [notify, setNotify] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title="Reschedule meeting"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="wsx-btn" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="wsx-btn wsx-btn--primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await wsApi.reschedule(meeting.id, { date, time, timezone: meeting.timezone || browserZone(), durationMin: dur, notify });
                onDone("Meeting rescheduled. Pending reminders were moved and the contact was notified if they agreed to emails.");
              } catch (e) {
                setErr(wsError(e).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Reschedule
          </button>
        </>
      }
    >
      {err && <div className="wsx-toast wsx-toast--error">{err}</div>}
      <div className="wsx-grid wsx-grid--3">
        <Field label="New date">
          <input className="wsx-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="New time">
          <input className="wsx-input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
        <Field label="Duration (min)">
          <input className="wsx-input" type="number" min={5} max={1440} value={dur} onChange={(e) => setDur(Number(e.target.value))} />
        </Field>
      </div>
      <label className="wsx-check" style={{ marginTop: 10 }}>
        <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
        <span>Email the new time to the contact (only if they agreed to receive emails)</span>
      </label>
      <small style={{ color: "#55627f" }}>Time zone: {meeting.timezone}</small>
    </Modal>
  );
}

function CancelDialog({ meeting, onClose, onDone }: { meeting: Lean; onClose: () => void; onDone: (t: string) => void }) {
  const [notify, setNotify] = useState(true);
  return (
    <Confirm
      title="Cancel meeting"
      danger
      reason
      confirm="Cancel meeting"
      onClose={onClose}
      text={
        <>
          <p>Cancel the meeting on {fmtWhen(meeting.startsAt)}? Pending emails and reminders for it are stopped{meeting.method === "fockis_meeting" ? " and the Fockis Meeting is cancelled" : ""}.</p>
          <label className="wsx-check">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
            <span>Send a cancellation email (only if the contact agreed to receive emails)</span>
          </label>
        </>
      }
      onYes={async (reason) => {
        await wsApi.cancelMeeting(meeting.id, { reason, notify });
        onDone("Meeting cancelled.");
      }}
    />
  );
}

function FollowUpDialog({ meeting, onClose, onDone }: { meeting: Lean; onClose: () => void; onDone: (id: string) => void }) {
  const { can } = useWs();
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  const [method, setMethod] = useState(can("fockis_meeting", false) ? "fockis_meeting" : "in_person");
  const [purpose, setPurpose] = useState("");
  const [confirm, setConfirm] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title="Schedule the next meeting"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="wsx-btn" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="wsx-btn wsx-btn--primary"
            disabled={busy || !date}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await wsApi.followUp(meeting.id, { followUp: { date, time, timezone: meeting.timezone || browserZone(), durationMin: meeting.durationMin, method, purpose, confirmation: { send: confirm }, reminders: { me: [1440, 60], contact: [] } } });
                onDone(r.nextMeeting?.id ?? r.meeting?.nextMeetingId ?? meeting.id);
              } catch (e) {
                setErr(wsError(e).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Schedule
          </button>
        </>
      }
    >
      {err && <div className="wsx-toast wsx-toast--error">{err}</div>}
      <div className="wsx-grid wsx-grid--3">
        <Field label="Date" required>
          <input className="wsx-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Time" required>
          <input className="wsx-input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
        <Field label="Method">
          <select className="wsx-select" value={method} onChange={(e) => setMethod(e.target.value)}>
            {Object.entries(METHOD_LABEL).map(([k, v]) => (
              <option key={k} value={k} disabled={k === "fockis_meeting" && !can("fockis_meeting", false)}>
                {v}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Purpose">
        <input className="wsx-input" value={purpose} onChange={(e) => setPurpose(e.target.value)} />
      </Field>
      <label className="wsx-check" style={{ marginTop: 8 }}>
        <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
        <span>Send a confirmation email (only if the contact agreed to receive emails)</span>
      </label>
      <small style={{ color: "#55627f" }}>You get reminders 24 hours and 1 hour before.</small>
    </Modal>
  );
}

function NotesDialog({ meeting, onClose, onDone }: { meeting: Lean; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ notes: meeting.notes ?? "", agreements: meeting.agreements ?? "", decisions: meeting.decisions ?? "", observations: meeting.observations ?? "" });
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal
      title="Edit notes"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="wsx-btn" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="wsx-btn wsx-btn--primary"
            onClick={async () => {
              try {
                await wsApi.updateMeeting(meeting.id, v);
                onDone();
              } catch (e) {
                setErr(wsError(e).message);
              }
            }}
          >
            Save
          </button>
        </>
      }
    >
      {err && <div className="wsx-toast wsx-toast--error">{err}</div>}
      {(["notes", "agreements", "decisions", "observations"] as const).map((k) => (
        <Field key={k} label={k[0].toUpperCase() + k.slice(1)}>
          <textarea className="wsx-textarea" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
        </Field>
      ))}
    </Modal>
  );
}
