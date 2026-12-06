/**
 * WorkspacePages.tsx — Overview, My Contacts (+ detail), My Notes, My Tasks,
 * My Calendar, Reminders, Scheduled Emails / Email History (+ detail),
 * My Documents and the public recipient page. All data comes from the
 * workspace API; empty states say so instead of showing sample data.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  AlarmClock,
  Archive,
  Bell,
  CalendarDays,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Folder,
  Home,
  Mail,
  NotebookPen,
  Pause,
  Pencil,
  Pin,
  Play,
  Plus,
  RotateCw,
  Search,
  Send,
  SkipForward,
  Trash2,
  UserRound,
  Users,
  Video,
  XCircle,
} from "lucide-react";

import api from "../../../api/api";
import { Empty, FeatureGate, FockisMark, PageHead, StatusBadge, useWs } from "../WorkspaceLayout";
import { Check, Confirm, EmailPreview, Field, Modal, Section } from "../wsParts";
import { METHOD_LABEL, browserZone, fmtDate, fmtTime, fmtWhen, wsApi, wsError, type Contact, type EmailRow, type Lean, type ListItem } from "../wsApi";

const errText = (e: unknown) => wsError(e).message;

/* ================================================================ overview */

export function OverviewPage(): React.JSX.Element {
  const { access, can } = useWs();
  const [d, setD] = useState<Lean | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    wsApi
      .dashboard()
      .then(setD)
      .catch((e) => setError(errText(e)));
  }, []);
  const first = access?.me.firstName;
  return (
    <div>
      <PageHead
        icon={Home}
        title={first ? `Welcome back, ${first}` : "Overview"}
        sub="Your meetings, follow-ups, tasks and emails in one place."
        actions={
          can("meetings") && (
            <Link className="wsx-btn wsx-btn--primary" to="/workspace/meetings/new">
              <Plus /> New Meeting Record
            </Link>
          )
        }
      />
      {error && <div className="wsx-toast wsx-toast--error">{error}</div>}
      {!d ? (
        !error && <div className="wsx-loading">Loading…</div>
      ) : (
        <>
          <div className="wsx-stats">
            <Link className="wsx-stat" to="/workspace/meetings" style={{ textDecoration: "none" }}>
              <strong>{d.counts.meetings}</strong>
              <span>Meetings</span>
            </Link>
            <Link className="wsx-stat" to="/workspace/contacts" style={{ textDecoration: "none" }}>
              <strong>{d.counts.contacts}</strong>
              <span>Contacts</span>
            </Link>
            <Link className="wsx-stat" to="/workspace/tasks" style={{ textDecoration: "none" }}>
              <strong>{d.counts.openTasks}</strong>
              <span>Open tasks</span>
            </Link>
            <Link className="wsx-stat" to="/workspace/notes" style={{ textDecoration: "none" }}>
              <strong>{d.counts.notes}</strong>
              <span>Notes</span>
            </Link>
          </div>
          {d.failedEmails.length > 0 && (
            <div className="wsx-toast wsx-toast--error" style={{ marginBottom: 10 }}>
              <span>
                {d.failedEmails.length} email{d.failedEmails.length > 1 ? "s" : ""} could not be sent in the last 30 days.
              </span>
              <Link className="wsx-btn wsx-btn--sm" to="/workspace/emails/history?status=failed">
                Review
              </Link>
            </div>
          )}
          <div className="wsx-cols">
            <OvList title="Today" icon={CalendarDays} empty="No meetings today." items={d.today} render={(m: Lean) => <MeetingLine m={m} />} />
            <OvList title="Upcoming Meetings" icon={Video} empty="No upcoming meetings." items={d.upcoming} render={(m: Lean) => <MeetingLine m={m} />} />
            <OvList title="Waiting for Follow-Up" icon={Users} empty="Nothing waiting." items={d.followUps} render={(m: Lean) => <MeetingLine m={m} />} />
            <OvList
              title="Tasks"
              icon={CheckSquare}
              empty="No open tasks."
              items={[...d.overdueTasks, ...d.pendingTasks]}
              render={(t: Lean) => (
                <>
                  <div className="wsx-list__main">
                    <Link to="/workspace/tasks">{t.title}</Link>
                    <small>{t.dueAt ? `Due ${fmtWhen(t.dueAt)}` : "No due date"}</small>
                  </div>
                  <StatusBadge status={t.status} />
                </>
              )}
            />
            <OvList
              title="Reminders This Week"
              icon={Bell}
              empty="No reminders this week."
              items={d.reminders}
              render={(r: Lean) => (
                <div className="wsx-list__main">
                  <Link to="/workspace/reminders">{r.title}</Link>
                  <small>{fmtWhen(r.fireAt)}</small>
                </div>
              )}
            />
            <OvList
              title="Scheduled Emails"
              icon={Mail}
              empty="No scheduled emails."
              items={d.scheduledEmails}
              render={(e: Lean) => (
                <div className="wsx-list__main">
                  <Link to={`/workspace/emails/${e.id}`}>{e.subject}</Link>
                  <small>
                    To {e.to} · {fmtWhen(e.sendAt)}
                  </small>
                </div>
              )}
            />
            <OvList
              title="Recent Notes"
              icon={NotebookPen}
              empty="No notes yet."
              items={d.recentNotes}
              render={(n: Lean) => (
                <div className="wsx-list__main">
                  <Link to="/workspace/notes">{n.title || "Untitled note"}</Link>
                  <small>Updated {fmtDate(n.updatedAt)}</small>
                </div>
              )}
            />
            <OvList
              title="New Contacts"
              icon={UserRound}
              empty="No contacts yet."
              items={d.recentContacts}
              render={(c: Lean) => (
                <div className="wsx-list__main">
                  <Link to={`/workspace/contacts/${c.id}`}>{c.fullName}</Link>
                  <small>{[c.organization, c.email].filter(Boolean).join(" · ")}</small>
                </div>
              )}
            />
          </div>
          {access?.usage?.some((u) => u.limit !== null) && (
            <Section icon={CheckSquare} title="Usage">
              <UsageBars usage={access.usage} />
            </Section>
          )}
        </>
      )}
    </div>
  );
}

function OvList({ title, icon, empty, items, render }: { title: string; icon: typeof Home; empty: string; items: Lean[]; render: (x: Lean) => React.ReactNode }) {
  return (
    <Section icon={icon} title={title}>
      {items.length ? (
        <ul className="wsx-list">
          {items.map((x) => (
            <li key={x.id}>{render(x)}</li>
          ))}
        </ul>
      ) : (
        <p style={{ margin: 0, color: "#55627f" }}>{empty}</p>
      )}
    </Section>
  );
}

function MeetingLine({ m }: { m: Lean }) {
  return (
    <>
      <div className="wsx-list__main">
        <Link to={`/workspace/meetings/${m.id}`}>{m.title}</Link>
        <small>
          {fmtWhen(m.startsAt)} · {METHOD_LABEL[m.method] ?? m.method}
        </small>
      </div>
      {m.joinLink && (
        <a className="wsx-btn wsx-btn--sm" href={m.joinLink} target="_blank" rel="noopener noreferrer">
          <Video /> Join
        </a>
      )}
    </>
  );
}

export function UsageBars({ usage }: { usage: { key: string; label: string; period: string; used: number; limit: number | null }[] }) {
  return (
    <ul className="wsx-list">
      {usage.map((u) => (
        <li key={u.key} style={{ display: "block" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <b>{u.label}</b>
            <span>
              {u.used}
              {u.limit === null ? " (unlimited)" : ` of ${u.limit}`} {u.period === "month" ? "this month" : ""}
            </span>
          </div>
          {u.limit !== null && u.limit > 0 && (
            <div style={{ height: 6, background: "#e3e9f5", borderRadius: 4, marginTop: 4 }} role="progressbar" aria-valuenow={u.used} aria-valuemin={0} aria-valuemax={u.limit} aria-label={u.label}>
              <div style={{ width: `${Math.min(100, (u.used / u.limit) * 100)}%`, height: "100%", borderRadius: 4, background: u.used >= u.limit ? "#c62828" : "#1652c8" }} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/* ================================================================ contacts */

const blankContact = { firstName: "", lastName: "", email: "", phone: "", organization: "", title: "", category: "", language: "", address: "", info: "" };

function ContactForm({ initial, onClose, onSaved }: { initial?: Contact | null; onClose: () => void; onSaved: (c: Contact) => void }) {
  const [v, setV] = useState({ ...blankContact, ...(initial ?? {}) });
  const [lists, setLists] = useState<Record<string, ListItem[]>>({});
  const [err, setErr] = useState<string | null>(null);
  const [dupe, setDupe] = useState(false);
  useEffect(() => {
    wsApi.lists().then(setLists).catch(() => undefined);
  }, []);
  const save = async (force = false) => {
    try {
      const body = { firstName: v.firstName, lastName: v.lastName, email: v.email, phone: v.phone, organization: v.organization, title: v.title, category: v.category, language: v.language, address: v.address, info: v.info, force };
      const c = initial ? await wsApi.updateContact(initial.id, body) : await wsApi.createContact(body);
      onSaved(c);
    } catch (e) {
      const x = wsError(e);
      if (x.code === "DUPLICATE_CONTACT") setDupe(true);
      setErr(x.message);
    }
  };
  const f = (k: keyof typeof blankContact, label: string, type = "text") => (
    <Field label={label} required={k === "firstName"}>
      <input className="wsx-input" type={type} value={(v as Lean)[k] ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
    </Field>
  );
  return (
    <Modal
      title={initial ? "Edit contact" : "New contact"}
      onClose={onClose}
      foot={
        <>
          <button type="button" className="wsx-btn" onClick={onClose}>
            Close
          </button>
          {dupe && (
            <button type="button" className="wsx-btn" onClick={() => void save(true)}>
              Save anyway
            </button>
          )}
          <button type="button" className="wsx-btn wsx-btn--primary" onClick={() => void save()}>
            Save contact
          </button>
        </>
      }
    >
      {err && <div className="wsx-toast wsx-toast--error" style={{ marginBottom: 8 }}>{err}</div>}
      <div className="wsx-grid wsx-grid--2">
        {f("firstName", "First name")}
        {f("lastName", "Last name")}
        {f("email", "Email", "email")}
        {f("phone", "Phone", "tel")}
        {f("organization", "Organization")}
        {f("title", "Position / Title")}
        <Field label="Category">
          <select className="wsx-select" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })}>
            <option value="">—</option>
            {(lists.contact_categories ?? []).map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Preferred language">
          <select className="wsx-select" value={v.language} onChange={(e) => setV({ ...v, language: e.target.value })}>
            <option value="">—</option>
            {(lists.languages ?? []).map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {f("address", "Address")}
      <Field label="Additional information">
        <textarea className="wsx-textarea" value={v.info} onChange={(e) => setV({ ...v, info: e.target.value })} />
      </Field>
    </Modal>
  );
}

export function ContactsPage(): React.JSX.Element {
  const { can } = useWs();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [data, setData] = useState<{ items: Contact[]; total: number; pages: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const page = Number(params.get("page") || 1);
  const archived = params.get("archived") === "1";
  const navigate = useNavigate();
  const load = useCallback(() => {
    wsApi
      .contacts({ q: params.get("q") ?? "", page, archived: archived ? "1" : undefined, category: params.get("category") ?? undefined })
      .then(setData)
      .catch((e) => setError(errText(e)));
  }, [params, page, archived]);
  useEffect(load, [load]);

  const exportCsv = async () => {
    try {
      const r = await api.get(wsApi.contactsCsvUrl, { responseType: "blob" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(r.data as Blob);
      a.download = "my-contacts.csv";
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      setError(errText(e));
    }
  };

  return (
    <FeatureGate feature="contacts">
      <PageHead
        icon={UserRound}
        title="My Contacts"
        sub="People you met. Contacts are added automatically when you save a meeting."
        actions={
          <>
            <button type="button" className="wsx-btn" onClick={() => void exportCsv()}>
              <Download /> Export CSV
            </button>
            {can("contacts") && (
              <button type="button" className="wsx-btn wsx-btn--primary" onClick={() => setForm(true)}>
                <Plus /> New Contact
              </button>
            )}
          </>
        }
      />
      <div className="wsx-tabs">
        <button type="button" className={!archived ? "is-on" : ""} onClick={() => setParams({})}>
          Active
        </button>
        <button type="button" className={archived ? "is-on" : ""} onClick={() => setParams({ archived: "1" })}>
          Archived
        </button>
      </div>
      <form
        className="wsx-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          setParams((p) => (q ? p.set("q", q) : p.delete("q"), p.delete("page"), p));
        }}
      >
        <span className="wsx-iconinput wsx-grow">
          <Search aria-hidden="true" />
          <input className="wsx-input" aria-label="Search contacts" placeholder="Search name, email, phone or organization" value={q} onChange={(e) => setQ(e.target.value)} />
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
          <Empty title="No contacts found" text="Contacts appear here when you save a meeting record or add them yourself." />
        ) : (
          <div className="wsx-tablewrap">
            <table className="wsx-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th>Organization</th>
                  <th>Last activity</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((c) => (
                  <tr key={c.id} onClick={() => navigate(`/workspace/contacts/${c.id}`)} style={{ cursor: "pointer" }}>
                    <td>
                      <Link to={`/workspace/contacts/${c.id}`} onClick={(e) => e.stopPropagation()}>
                        <b>{c.fullName}</b>
                      </Link>
                      {c.title && <small style={{ display: "block", color: "#55627f" }}>{c.title}</small>}
                    </td>
                    <td>{c.email || "—"}</td>
                    <td>{c.phone || "—"}</td>
                    <td>{c.organization || "—"}</td>
                    <td>{fmtDate(c.lastActivityAt ?? c.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager page={page} pages={data.pages} total={data.total} noun="contact" setParams={setParams} />
          </div>
        )}
      </div>
      {form && (
        <ContactForm
          onClose={() => setForm(false)}
          onSaved={(c) => {
            setForm(false);
            navigate(`/workspace/contacts/${c.id}`);
          }}
        />
      )}
    </FeatureGate>
  );
}

function Pager({ page, pages, total, noun, setParams }: { page: number; pages: number; total: number; noun: string; setParams: ReturnType<typeof useSearchParams>[1] }) {
  return (
    <div className="wsx-pager">
      <span>
        {total} {noun}
        {total === 1 ? "" : "s"}
      </span>
      <button type="button" className="wsx-btn wsx-btn--sm" disabled={page <= 1} onClick={() => setParams((p) => (p.set("page", String(page - 1)), p))}>
        Previous
      </button>
      <span>
        Page {page} of {pages}
      </span>
      <button type="button" className="wsx-btn wsx-btn--sm" disabled={page >= pages} onClick={() => setParams((p) => (p.set("page", String(page + 1)), p))}>
        Next
      </button>
    </div>
  );
}

const PURPOSE: Record<string, string> = { thank_you: "Thank you emails", confirmation: "Meeting confirmations", reminders: "Meeting reminders", follow_up: "Follow-up emails" };

export function ContactDetailPage(): React.JSX.Element {
  const { id = "" } = useParams();
  const { can } = useWs();
  const navigate = useNavigate();
  const [d, setD] = useState<Lean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState(false);
  const [del, setDel] = useState(false);
  const [mode, setMode] = useState<"keep_history" | "erase">("keep_history");
  const load = useCallback(() => {
    wsApi
      .contact(id)
      .then(setD)
      .catch((e) => setError(errText(e)));
  }, [id]);
  useEffect(load, [load]);
  if (error && !d) return <div className="wsx-toast wsx-toast--error">{error}</div>;
  if (!d) return <div className="wsx-loading">Loading…</div>;
  const c: Contact = d.contact;
  const setConsent = async (purpose: string, granted: boolean) => {
    try {
      await wsApi.setConsent({ contactId: c.id, email: c.email, purpose, granted, method: "verbal" });
      load();
    } catch (e) {
      setError(errText(e));
    }
  };
  return (
    <div>
      <PageHead
        icon={UserRound}
        title={c.fullName}
        sub={[c.title, c.organization].filter(Boolean).join(" · ")}
        actions={
          can("contacts") && (
            <>
              {can("meetings") && (
                <Link className="wsx-btn wsx-btn--primary" to="/workspace/meetings/new">
                  <Plus /> New Meeting
                </Link>
              )}
              <button type="button" className="wsx-btn" onClick={() => setEdit(true)}>
                <Pencil /> Edit
              </button>
              <button
                type="button"
                className="wsx-btn wsx-btn--ghost"
                onClick={async () => {
                  try {
                    await wsApi.updateContact(c.id, { archived: !c.archived });
                    load();
                  } catch (e) {
                    setError(errText(e));
                  }
                }}
              >
                <Archive /> {c.archived ? "Restore" : "Archive"}
              </button>
              <button type="button" className="wsx-btn wsx-btn--danger" onClick={() => setDel(true)}>
                <Trash2 /> Delete
              </button>
            </>
          )
        }
      />
      {error && <div className="wsx-toast wsx-toast--error" style={{ marginBottom: 10 }}>{error}</div>}
      <div className="wsx-cols">
        <div>
          <Section icon={UserRound} title="Contact Details">
            <dl className="wsx-kv">
              <dt>Email</dt>
              <dd>{c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : "—"}</dd>
              <dt>Phone</dt>
              <dd>{c.phone ? <a href={`tel:${c.phone}`}>{c.phone}</a> : "—"}</dd>
              <dt>Organization</dt>
              <dd>{c.organization || "—"}</dd>
              <dt>Language</dt>
              <dd>{c.language || "—"}</dd>
              {c.address && (
                <>
                  <dt>Address</dt>
                  <dd>{c.address}</dd>
                </>
              )}
              {c.info && (
                <>
                  <dt>Information</dt>
                  <dd style={{ whiteSpace: "pre-wrap" }}>{c.info}</dd>
                </>
              )}
            </dl>
          </Section>
          <Section icon={Mail} title="Email Permissions">
            {!c.email ? (
              <p style={{ margin: 0, color: "#55627f" }}>Add an email address to record permissions.</p>
            ) : (
              Object.entries(PURPOSE).map(([k, label]) => {
                const s = d.consents?.[k] ?? { status: "none" };
                return (
                  <div key={k} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0" }}>
                    <Check label={label} checked={s.status === "granted"} disabled={!can("contacts")} onChange={(v) => void setConsent(k, v)} />
                    <small style={{ color: "#55627f", marginLeft: "auto" }}>{s.status === "granted" ? `Agreed ${fmtDate(s.recordedAt)} (${s.method})` : s.status === "withdrawn" ? `Withdrawn ${fmtDate(s.withdrawnAt)}` : "Not recorded"}</small>
                  </div>
                );
              })
            )}
          </Section>
          <Section icon={NotebookPen} title="Agreements">
            {d.agreements.length ? (
              <ul className="wsx-list">
                {d.agreements.map((a: Lean) => (
                  <li key={a.meetingId}>
                    <div className="wsx-list__main">
                      <Link to={`/workspace/meetings/${a.meetingId}`}>{fmtDate(a.date)}</Link>
                      <small style={{ whiteSpace: "pre-wrap" }}>{a.text}</small>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p style={{ margin: 0, color: "#55627f" }}>None recorded.</p>
            )}
          </Section>
        </div>
        <div>
          <Section icon={CalendarDays} title="Meetings">
            {[...d.upcoming, ...d.previous].length ? (
              <ul className="wsx-list">
                {[...d.upcoming, ...d.previous].map((m: Lean) => (
                  <li key={m.id}>
                    <MeetingLine m={m} />
                    <StatusBadge status={m.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <p style={{ margin: 0, color: "#55627f" }}>No meetings yet.</p>
            )}
          </Section>
          <Section icon={CheckSquare} title="Tasks">
            {d.tasks.length ? (
              <ul className="wsx-list">
                {d.tasks.map((t: Lean) => (
                  <li key={t.id}>
                    <div className="wsx-list__main">
                      <b>{t.title}</b>
                      <small>{t.dueAt ? `Due ${fmtWhen(t.dueAt)}` : ""}</small>
                    </div>
                    <StatusBadge status={t.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <p style={{ margin: 0, color: "#55627f" }}>No tasks.</p>
            )}
          </Section>
          <Section icon={Mail} title="Emails">
            {d.emails.length ? (
              <ul className="wsx-list">
                {d.emails.map((e: Lean) => (
                  <li key={e.id}>
                    <div className="wsx-list__main">
                      <Link to={`/workspace/emails/${e.id}`}>{e.subject}</Link>
                      <small>{fmtWhen(e.sentAt ?? e.sendAt)}</small>
                    </div>
                    <StatusBadge status={e.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <p style={{ margin: 0, color: "#55627f" }}>No emails.</p>
            )}
          </Section>
          <Section icon={Bell} title="History">
            <ul className="wsx-list">
              {d.activity.map((a: Lean, i: number) => (
                <li key={i}>
                  <div className="wsx-list__main">
                    <b style={{ textTransform: "capitalize" }}>
                      {a.entityType} {String(a.action).replace(/_/g, " ")}
                    </b>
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
      {edit && (
        <ContactForm
          initial={c}
          onClose={() => setEdit(false)}
          onSaved={() => {
            setEdit(false);
            load();
          }}
        />
      )}
      {del && (
        <Confirm
          title="Delete contact"
          danger
          confirm="Delete contact"
          onClose={() => setDel(false)}
          text={
            <>
              <p>Pending emails and reminders to {c.fullName} are cancelled.</p>
              <label className="wsx-radio">
                <input type="radio" checked={mode === "keep_history"} onChange={() => setMode("keep_history")} />
                <span>Keep meeting history (the name stays on past meeting records)</span>
              </label>
              <label className="wsx-radio">
                <input type="radio" checked={mode === "erase"} onChange={() => setMode("erase")} />
                <span>Erase personal details from meeting records too</span>
              </label>
            </>
          }
          onYes={async () => {
            try {
              await wsApi.deleteContact(c.id, mode);
              navigate("/workspace/contacts");
            } catch (e) {
              setError(errText(e));
              setDel(false);
            }
          }}
        />
      )}
    </div>
  );
}

/* ================================================================ notes */

export function NotesPage(): React.JSX.Element {
  const { can } = useWs();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [data, setData] = useState<{ items: Lean[]; total: number; pages: number; folders: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Lean | null>(null);
  const archived = params.get("archived") === "1";
  const load = useCallback(() => {
    wsApi
      .notes({ q: params.get("q") ?? "", folder: params.get("folder") ?? undefined, archived: archived ? "1" : undefined, page: params.get("page") ?? 1 })
      .then(setData)
      .catch((e) => setError(errText(e)));
  }, [params, archived]);
  useEffect(load, [load]);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      load();
    } catch (e) {
      setError(errText(e));
    }
  };
  return (
    <FeatureGate feature="notes">
      <PageHead
        icon={NotebookPen}
        title="My Notes"
        sub="Private notes. Pin the important ones, file them in folders or turn them into tasks."
        actions={
          can("notes") && (
            <button type="button" className="wsx-btn wsx-btn--primary" onClick={() => setEditing({ title: "", content: "", folder: params.get("folder") ?? "", tags: [], pinned: false, priority: "normal" })}>
              <Plus /> New Note
            </button>
          )
        }
      />
      <div className="wsx-tabs">
        <button type="button" className={!archived && !params.get("folder") ? "is-on" : ""} onClick={() => setParams({})}>
          All notes
        </button>
        {data?.folders.map((f) => (
          <button key={f} type="button" className={params.get("folder") === f ? "is-on" : ""} onClick={() => setParams({ folder: f })}>
            <Folder style={{ width: 14, height: 14 }} /> {f}
          </button>
        ))}
        <button type="button" className={archived ? "is-on" : ""} onClick={() => setParams({ archived: "1" })}>
          Archived
        </button>
      </div>
      <form
        className="wsx-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          setParams((p) => (q ? p.set("q", q) : p.delete("q"), p));
        }}
      >
        <span className="wsx-iconinput wsx-grow">
          <Search aria-hidden="true" />
          <input className="wsx-input" aria-label="Search notes" placeholder="Search notes" value={q} onChange={(e) => setQ(e.target.value)} />
        </span>
        <button type="submit" className="wsx-btn">
          Search
        </button>
      </form>
      {error && <div className="wsx-toast wsx-toast--error">{error}</div>}
      {!data ? (
        <div className="wsx-loading">Loading…</div>
      ) : !data.items.length ? (
        <div className="wsx-card">
          <Empty title="No notes" text="Write your first note." />
        </div>
      ) : (
        <div className="wsx-cols">
          {data.items.map((n) => (
            <section key={n.id} className="wsx-sec">
              <header className="wsx-sec__head">
                {n.pinned ? <Pin aria-label="Pinned" /> : <NotebookPen aria-hidden="true" />}
                <h2 style={{ fontSize: 17 }}>{n.title || "Untitled note"}</h2>
                <div className="wsx-sec__extra wsx-actions" style={{ display: "flex", gap: 4 }}>
                  {can("notes") && (
                    <>
                      <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label="Edit" onClick={() => setEditing(n)}>
                        <Pencil />
                      </button>
                      <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label={n.pinned ? "Unpin" : "Pin"} onClick={() => void act(() => wsApi.updateNote(n.id, { pinned: !n.pinned }))}>
                        <Pin />
                      </button>
                      <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label="Duplicate" onClick={() => void act(() => wsApi.duplicateNote(n.id))}>
                        <Copy />
                      </button>
                      {can("tasks") && !n.taskId && (
                        <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label="Make a task" title="Make a task" onClick={() => void act(() => wsApi.noteToTask(n.id, {}))}>
                          <CheckSquare />
                        </button>
                      )}
                      <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label={n.archived ? "Restore" : "Archive"} onClick={() => void act(() => wsApi.updateNote(n.id, { archived: !n.archived }))}>
                        <Archive />
                      </button>
                      <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label="Delete" onClick={() => window.confirm("Delete this note permanently?") && void act(() => wsApi.deleteNote(n.id))}>
                        <Trash2 />
                      </button>
                    </>
                  )}
                </div>
              </header>
              <div className="wsx-sec__body">
                <div style={{ whiteSpace: "pre-wrap", maxHeight: 160, overflow: "hidden" }}>{n.content}</div>
                <small style={{ color: "#55627f" }}>
                  {n.folder && `${n.folder} · `}
                  {(n.tags ?? []).map((t: string) => `#${t} `)}Updated {fmtDate(n.updatedAt)}
                  {n.meetingId && (
                    <>
                      {" · "}
                      <Link to={`/workspace/meetings/${n.meetingId}`}>Meeting</Link>
                    </>
                  )}
                </small>
              </div>
            </section>
          ))}
        </div>
      )}
      {editing && <NoteDialog note={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </FeatureGate>
  );
}

function NoteDialog({ note, onClose, onSaved }: { note: Lean; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ title: note.title ?? "", content: note.content ?? "", folder: note.folder ?? "", tags: (note.tags ?? []).join(", "), priority: note.priority ?? "normal" });
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    const body = { ...v, tags: v.tags.split(",").map((t: string) => t.trim()).filter(Boolean) };
    try {
      if (note.id) await wsApi.updateNote(note.id, body);
      else await wsApi.createNote(body);
      onSaved();
    } catch (e) {
      setErr(errText(e));
    }
  };
  return (
    <Modal
      title={note.id ? "Edit note" : "New note"}
      onClose={onClose}
      foot={
        <>
          <button type="button" className="wsx-btn" onClick={onClose}>
            Close
          </button>
          <button type="button" className="wsx-btn wsx-btn--primary" onClick={() => void save()}>
            Save note
          </button>
        </>
      }
    >
      {err && <div className="wsx-toast wsx-toast--error">{err}</div>}
      <Field label="Title">
        <input className="wsx-input" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
      </Field>
      <Field label="Note">
        <textarea className="wsx-textarea" style={{ minHeight: 180 }} value={v.content} onChange={(e) => setV({ ...v, content: e.target.value })} />
      </Field>
      <div className="wsx-grid wsx-grid--3">
        <Field label="Folder">
          <input className="wsx-input" value={v.folder} onChange={(e) => setV({ ...v, folder: e.target.value })} />
        </Field>
        <Field label="Tags (comma separated)">
          <input className="wsx-input" value={v.tags} onChange={(e) => setV({ ...v, tags: e.target.value })} />
        </Field>
        <Field label="Priority">
          <select className="wsx-select" value={v.priority} onChange={(e) => setV({ ...v, priority: e.target.value })}>
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
          </select>
        </Field>
      </div>
    </Modal>
  );
}

/* ================================================================ tasks */

const TASK_VIEWS: [string, string][] = [
  ["", "All open"],
  ["today", "Today"],
  ["upcoming", "Upcoming"],
  ["overdue", "Overdue"],
  ["completed", "Completed"],
];

export function TasksPage(): React.JSX.Element {
  const { can } = useWs();
  const [params, setParams] = useSearchParams();
  const view = params.get("view") ?? "";
  const [data, setData] = useState<{ items: Lean[]; total: number; pages: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Lean | null>(null);
  const load = useCallback(() => {
    wsApi
      .tasks({ view: view || undefined, page: params.get("page") ?? 1 })
      .then((r) => setData(view ? r : { ...r, items: r.items.filter((t) => t.storedStatus !== "completed" && t.storedStatus !== "cancelled") }))
      .catch((e) => setError(errText(e)));
  }, [view, params]);
  useEffect(load, [load]);
  const setStatus = async (t: Lean, status: string) => {
    try {
      await wsApi.updateTask(t.id, { status });
      load();
    } catch (e) {
      setError(errText(e));
    }
  };
  return (
    <FeatureGate feature="tasks">
      <PageHead
        icon={CheckSquare}
        title="My Tasks"
        sub="Actions from your meetings and your own to-dos."
        actions={
          can("tasks") && (
            <button type="button" className="wsx-btn wsx-btn--primary" onClick={() => setEditing({ title: "", description: "", priority: "normal", dueAt: null })}>
              <Plus /> New Task
            </button>
          )
        }
      />
      <div className="wsx-tabs">
        {TASK_VIEWS.map(([k, v]) => (
          <button key={k} type="button" className={view === k ? "is-on" : ""} onClick={() => setParams(k ? { view: k } : {})}>
            {v}
          </button>
        ))}
      </div>
      {error && <div className="wsx-toast wsx-toast--error">{error}</div>}
      <div className="wsx-card">
        {!data ? (
          <div className="wsx-loading">Loading…</div>
        ) : !data.items.length ? (
          <Empty title="No tasks here" />
        ) : (
          <ul className="wsx-list" style={{ padding: "0 14px" }}>
            {data.items.map((t) => (
              <li key={t.id}>
                <input type="checkbox" aria-label={`Complete ${t.title}`} checked={t.storedStatus === "completed"} disabled={!can("tasks")} onChange={(e) => void setStatus(t, e.target.checked ? "completed" : "pending")} style={{ width: 18, height: 18 }} />
                <div className="wsx-list__main">
                  <b style={{ textDecoration: t.storedStatus === "completed" ? "line-through" : undefined }}>{t.title}</b>
                  <small>
                    {t.dueAt ? `Due ${fmtWhen(t.dueAt)}` : "No due date"} · {t.priority} priority
                    {t.meetingId && (
                      <>
                        {" · "}
                        <Link to={`/workspace/meetings/${t.meetingId}`}>from a meeting</Link>
                      </>
                    )}
                  </small>
                </div>
                <StatusBadge status={t.status} />
                {can("tasks") && (
                  <>
                    <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label="Edit task" onClick={() => setEditing(t)}>
                      <Pencil />
                    </button>
                    <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label="Delete task" onClick={async () => {
                      if (!window.confirm("Delete this task?")) return;
                      try {
                        await wsApi.deleteTask(t.id);
                        load();
                      } catch (e) {
                        setError(errText(e));
                      }
                    }}>
                      <Trash2 />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {editing && <TaskDialog task={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </FeatureGate>
  );
}

const toLocalInput = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function TaskDialog({ task, onClose, onSaved }: { task: Lean; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ title: task.title ?? "", description: task.description ?? "", priority: task.priority ?? "normal", due: toLocalInput(task.dueAt), status: task.storedStatus ?? "pending" });
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    const body = { title: v.title, description: v.description, priority: v.priority, dueAt: v.due ? new Date(v.due).toISOString() : null, status: v.status };
    try {
      if (task.id) await wsApi.updateTask(task.id, body);
      else await wsApi.createTask(body);
      onSaved();
    } catch (e) {
      setErr(errText(e));
    }
  };
  return (
    <Modal
      title={task.id ? "Edit task" : "New task"}
      onClose={onClose}
      foot={
        <>
          <button type="button" className="wsx-btn" onClick={onClose}>
            Close
          </button>
          <button type="button" className="wsx-btn wsx-btn--primary" onClick={() => void save()}>
            Save task
          </button>
        </>
      }
    >
      {err && <div className="wsx-toast wsx-toast--error">{err}</div>}
      <Field label="Title" required>
        <input className="wsx-input" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
      </Field>
      <Field label="Details">
        <textarea className="wsx-textarea" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
      </Field>
      <div className="wsx-grid wsx-grid--3">
        <Field label="Due">
          <input className="wsx-input" type="datetime-local" value={v.due} onChange={(e) => setV({ ...v, due: e.target.value })} />
        </Field>
        <Field label="Priority">
          <select className="wsx-select" value={v.priority} onChange={(e) => setV({ ...v, priority: e.target.value })}>
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>
        </Field>
        {task.id && (
          <Field label="Status">
            <select className="wsx-select" value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}>
              <option value="pending">Pending</option>
              <option value="in_progress">In progress</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </Field>
        )}
      </div>
    </Modal>
  );
}

/* ================================================================ calendar */

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function CalendarPage(): React.JSX.Element {
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [types, setTypes] = useState<string[]>(["meeting", "task", "reminder", "email"]);
  const [items, setItems] = useState<Lean[]>([]);
  const [error, setError] = useState<string | null>(null);
  const grid = useMemo(() => {
    const start = new Date(month);
    start.setDate(1 - start.getDay());
    return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  }, [month]);
  useEffect(() => {
    const from = grid[0];
    const to = new Date(grid[41].getFullYear(), grid[41].getMonth(), grid[41].getDate() + 1);
    wsApi
      .calendar(from.toISOString(), to.toISOString(), types)
      .then((r) => setItems(r.items))
      .catch((e) => setError(errText(e)));
  }, [grid, types]);
  const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const byDay = useMemo(() => {
    const m = new Map<string, Lean[]>();
    for (const it of items) {
      if (!it.start) continue;
      const k = key(new Date(it.start));
      m.set(k, [...(m.get(k) ?? []), it]);
    }
    return m;
  }, [items]);
  const todayKey = key(new Date());
  const href = (it: Lean) => (it.type === "meeting" ? `/workspace/meetings/${it.id}` : it.type === "task" ? "/workspace/tasks" : it.type === "reminder" ? "/workspace/reminders" : `/workspace/emails/${it.id}`);
  return (
    <FeatureGate feature="calendar">
      <PageHead
        icon={CalendarDays}
        title="My Calendar"
        sub={`Shown in your time zone (${browserZone()}).`}
        actions={
          <>
            <button type="button" className="wsx-btn" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
              <ChevronLeft />
            </button>
            <button type="button" className="wsx-btn" onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>
              Today
            </button>
            <button type="button" className="wsx-btn" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
              <ChevronRight />
            </button>
          </>
        }
      />
      <div className="wsx-toolbar">
        <h2 style={{ margin: 0, color: "#0c2461", marginRight: 12 }}>{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</h2>
        {[
          ["meeting", "Meetings"],
          ["task", "Tasks"],
          ["reminder", "Reminders"],
          ["email", "Scheduled emails"],
        ].map(([k, v]) => (
          <Check key={k} label={v} checked={types.includes(k)} onChange={(on) => setTypes(on ? [...types, k] : types.filter((x) => x !== k))} />
        ))}
      </div>
      {error && <div className="wsx-toast wsx-toast--error">{error}</div>}
      <div className="wsx-card" style={{ overflow: "hidden" }}>
        <div className="wsx-cal">
          {DOW.map((d) => (
            <div key={d} className="wsx-cal__dow">
              {d}
            </div>
          ))}
          {grid.map((d) => {
            const k = key(d);
            const list = byDay.get(k) ?? [];
            return (
              <div key={k} className={"wsx-cal__day" + (d.getMonth() !== month.getMonth() ? " is-out" : "") + (k === todayKey ? " is-today" : "")}>
                <b>{d.getDate()}</b>
                {list.slice(0, 4).map((it) => (
                  <Link key={`${it.type}${it.id}${it.start}`} to={href(it)} className={`wsx-cal__item wsx-cal__item--${it.type}`} title={`${fmtTime(it.start)} ${it.title}`}>
                    {it.type !== "task" && `${fmtTime(it.start)} `}
                    {it.title}
                  </Link>
                ))}
                {list.length > 4 && <small>+{list.length - 4} more</small>}
              </div>
            );
          })}
        </div>
      </div>
    </FeatureGate>
  );
}

/* ================================================================ reminders */

const FREQ: [string, string][] = [
  ["none", "Does not repeat"],
  ["daily", "Every day"],
  ["weekdays", "Every weekday"],
  ["weekly", "Every week"],
  ["monthly", "Every month"],
  ["yearly", "Every year"],
];

export function RemindersPage(): React.JSX.Element {
  const { can } = useWs();
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState<Lean[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const load = useCallback(() => {
    wsApi
      .reminders({ status: status || undefined })
      .then(setRows)
      .catch((e) => setError(errText(e)));
  }, [status]);
  useEffect(load, [load]);
  const act = async (id: string, action: string) => {
    try {
      await wsApi.reminderAction(id, action);
      load();
    } catch (e) {
      setError(errText(e));
    }
  };
  return (
    <FeatureGate feature="reminders">
      <PageHead
        icon={Bell}
        title="Reminders"
        sub="Reminders for you, and meeting reminders for people who agreed to receive them."
        actions={
          can("reminders") && (
            <button type="button" className="wsx-btn wsx-btn--primary" onClick={() => setForm(true)}>
              <Plus /> New Reminder
            </button>
          )
        }
      />
      <div className="wsx-tabs">
        {[
          ["", "Active"],
          ["sent", "Sent"],
          ["cancelled", "Cancelled"],
          ["failed", "Failed"],
          ["all", "All"],
        ].map(([k, v]) => (
          <button key={k} type="button" className={status === k ? "is-on" : ""} onClick={() => setStatus(k)}>
            {v}
          </button>
        ))}
      </div>
      {error && <div className="wsx-toast wsx-toast--error">{error}</div>}
      <div className="wsx-card">
        {!rows ? (
          <div className="wsx-loading">Loading…</div>
        ) : !rows.length ? (
          <Empty title="No reminders" />
        ) : (
          <ul className="wsx-list" style={{ padding: "0 14px" }}>
            {rows.map((r) => (
              <li key={r.id}>
                <AlarmClock style={{ width: 20, height: 20, color: "#0c2461" }} aria-hidden="true" />
                <div className="wsx-list__main">
                  <b>{r.title}</b>
                  <small>
                    {fmtWhen(r.fireAt)} · to {r.recipients === "me" ? "me" : r.recipients === "contact" ? "the contact" : "me and the contact"}
                    {r.recurrence?.freq && r.recurrence.freq !== "none" ? ` · ${FREQ.find(([k]) => k === r.recurrence.freq)?.[1] ?? r.recurrence.freq}` : ""}
                    {r.statusReason ? ` · ${r.statusReason}` : ""}
                    {r.meetingId && (
                      <>
                        {" · "}
                        <Link to={`/workspace/meetings/${r.meetingId}`}>meeting</Link>
                      </>
                    )}
                  </small>
                </div>
                <StatusBadge status={r.status} />
                {can("reminders") && (r.status === "active" || r.status === "paused") && (
                  <>
                    {r.status === "active" ? (
                      <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label="Pause" onClick={() => void act(r.id, "pause")}>
                        <Pause />
                      </button>
                    ) : (
                      <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label="Resume" onClick={() => void act(r.id, "resume")}>
                        <Play />
                      </button>
                    )}
                    {r.recurrence?.freq && r.recurrence.freq !== "none" && (
                      <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label="Skip next" title="Skip the next occurrence" onClick={() => void act(r.id, "skip")}>
                        <SkipForward />
                      </button>
                    )}
                    <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label="Cancel reminder" onClick={() => void act(r.id, "cancel")}>
                      <XCircle />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {form && <ReminderDialog onClose={() => setForm(false)} onSaved={() => { setForm(false); load(); }} />}
    </FeatureGate>
  );
}

function ReminderDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { can } = useWs();
  const [v, setV] = useState({ title: "", note: "", at: "", freq: "none", email: false });
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    if (!v.at) return setErr("Choose a date and time.");
    try {
      await wsApi.createReminder({ title: v.title, note: v.note, fireAt: new Date(v.at).toISOString(), timezone: browserZone(), recipients: "me", channels: v.email ? ["notification", "email"] : ["notification"], recurrence: { freq: v.freq } });
      onSaved();
    } catch (e) {
      setErr(errText(e));
    }
  };
  return (
    <Modal
      title="New reminder"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="wsx-btn" onClick={onClose}>
            Close
          </button>
          <button type="button" className="wsx-btn wsx-btn--primary" onClick={() => void save()}>
            Save reminder
          </button>
        </>
      }
    >
      {err && <div className="wsx-toast wsx-toast--error">{err}</div>}
      <Field label="What to remember" required>
        <input className="wsx-input" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
      </Field>
      <Field label="Note">
        <textarea className="wsx-textarea" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} />
      </Field>
      <div className="wsx-grid wsx-grid--2">
        <Field label="When" required>
          <input className="wsx-input" type="datetime-local" value={v.at} onChange={(e) => setV({ ...v, at: e.target.value })} />
        </Field>
        <Field label="Repeat">
          <select className="wsx-select" value={v.freq} onChange={(e) => setV({ ...v, freq: e.target.value })}>
            {FREQ.map(([k, l]) => (
              <option key={k} value={k} disabled={k !== "none" && !can("recurring_reminders", false)}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Check label="Also email me" checked={v.email} onChange={(x) => setV({ ...v, email: x })} />
    </Modal>
  );
}

/* ================================================================ emails */

export function EmailsPage({ history = false }: { history?: boolean }): React.JSX.Element {
  const { can } = useWs();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<{ items: EmailRow[]; total: number; pages: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [compose, setCompose] = useState(false);
  const page = Number(params.get("page") || 1);
  const load = useCallback(() => {
    wsApi
      .emails({ scope: history ? "history" : "scheduled", status: params.get("status") ?? undefined, q: params.get("q") ?? undefined, page })
      .then(setData)
      .catch((e) => setError(errText(e)));
  }, [history, params, page]);
  useEffect(load, [load]);
  const act = async (id: string, action: string) => {
    try {
      await wsApi.emailAction(id, action);
      load();
    } catch (e) {
      setError(errText(e));
    }
  };
  return (
    <div>
      <PageHead
        icon={Mail}
        title={history ? "Email History" : "Scheduled Emails"}
        sub={history ? "Every email Fockis sent or tried to send for you." : "Emails waiting to be sent. Pause, edit, reschedule or cancel them."}
        actions={
          !history &&
          can("scheduled_emails") && (
            <button type="button" className="wsx-btn wsx-btn--primary" onClick={() => setCompose(true)}>
              <Plus /> New Email
            </button>
          )
        }
      />
      <div className="wsx-tabs">
        <Link to="/workspace/emails" className={!history ? "is-on" : ""}>
          Scheduled
        </Link>
        <Link to="/workspace/emails/history" className={history && !params.get("status") ? "is-on" : ""}>
          History
        </Link>
        {history && (
          <button type="button" className={params.get("status") === "failed" ? "is-on" : ""} onClick={() => setParams({ status: "failed" })}>
            Failed
          </button>
        )}
      </div>
      {error && <div className="wsx-toast wsx-toast--error">{error}</div>}
      <div className="wsx-card">
        {!data ? (
          <div className="wsx-loading">Loading…</div>
        ) : !data.items.length ? (
          <Empty title={history ? "No emails sent yet" : "No scheduled emails"} />
        ) : (
          <div className="wsx-tablewrap">
            <table className="wsx-table">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th>To</th>
                  <th>{history ? "Sent" : "Send at"}</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.items.map((e) => (
                  <tr key={e.id}>
                    <td>
                      <Link to={`/workspace/emails/${e.id}`}>{e.subject}</Link>
                      <small style={{ display: "block", color: "#55627f", textTransform: "capitalize" }}>{e.category.replace(/_/g, " ")}</small>
                    </td>
                    <td>{e.toSelf ? "Me" : e.toName || e.to}</td>
                    <td>{fmtWhen(history ? (e.sentAt ?? e.sendAt) : e.sendAt)}</td>
                    <td>
                      <StatusBadge status={e.status} />
                      {(e.lastError || e.statusReason) && <small style={{ display: "block", color: "#55627f" }}>{e.lastError || e.statusReason}</small>}
                    </td>
                    <td className="wsx-actions">
                      {e.status === "scheduled" && (
                        <>
                          <button type="button" className="wsx-btn wsx-btn--sm" onClick={() => void act(e.id, "send_now")}>
                            <Send /> Send now
                          </button>
                          <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label="Pause" onClick={() => void act(e.id, "pause")}>
                            <Pause />
                          </button>
                        </>
                      )}
                      {e.status === "paused" && (
                        <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label="Resume" onClick={() => void act(e.id, "resume")}>
                          <Play />
                        </button>
                      )}
                      {["scheduled", "paused", "draft"].includes(e.status) && (
                        <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label="Cancel email" onClick={() => void act(e.id, "cancel")}>
                          <XCircle />
                        </button>
                      )}
                      {e.status === "failed" && (
                        <button type="button" className="wsx-btn wsx-btn--sm" onClick={() => void act(e.id, "retry")}>
                          <RotateCw /> Retry
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager page={page} pages={data.pages} total={data.total} noun="email" setParams={setParams} />
          </div>
        )}
      </div>
      {compose && <ComposeDialog onClose={() => setCompose(false)} onSaved={() => { setCompose(false); load(); }} />}
    </div>
  );
}

function ComposeDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [term, setTerm] = useState("");
  const [to, setTo] = useState<Contact[]>([]);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("Hello {{contact.firstName}},\n\n\n\n{{sender.signature}}");
  const [at, setAt] = useState("");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const t = window.setTimeout(() => {
      wsApi
        .contacts({ q: term })
        .then((r) => setContacts(r.items.filter((c) => c.email)))
        .catch(() => setContacts([]));
    }, 250);
    return () => window.clearTimeout(t);
  }, [term]);
  const html = body
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br/>")}</p>`)
    .join("");
  const send = async (action: "schedule" | "send_now" | "draft") => {
    try {
      await wsApi.createEmail({ recipients: to.map((c) => ({ contactId: c.id })), subject, body: html, sendAt: at ? new Date(at).toISOString() : null, timezone: browserZone(), category: "custom", action });
      onSaved();
    } catch (e) {
      setErr(errText(e));
    }
  };
  return (
    <Modal
      title="New email"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="wsx-btn" onClick={() => void send("draft")}>
            Save draft
          </button>
          <button type="button" className="wsx-btn" disabled={!to.length} onClick={() => void send("send_now")}>
            Send now
          </button>
          <button type="button" className="wsx-btn wsx-btn--primary" disabled={!to.length || !at} onClick={() => void send("schedule")}>
            Schedule
          </button>
        </>
      }
    >
      {err && <div className="wsx-toast wsx-toast--error">{err}</div>}
      <p style={{ marginTop: 0, color: "#55627f", fontSize: 13 }}>Up to 10 contacts who agreed to receive follow-up emails. This is not a bulk email tool.</p>
      <Field label="To">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
          {to.map((c) => (
            <button key={c.id} type="button" className="wsx-chip" onClick={() => setTo(to.filter((x) => x.id !== c.id))}>
              {c.fullName} ×
            </button>
          ))}
        </div>
        <input className="wsx-input" placeholder="Search my contacts" value={term} onChange={(e) => setTerm(e.target.value)} />
      </Field>
      {term && (
        <ul className="wsx-list">
          {contacts
            .filter((c) => !to.some((x) => x.id === c.id))
            .slice(0, 5)
            .map((c) => (
              <li key={c.id}>
                <div className="wsx-list__main">
                  <b>{c.fullName}</b>
                  <small>{c.email}</small>
                </div>
                <button type="button" className="wsx-btn wsx-btn--sm" disabled={to.length >= 10} onClick={() => { setTo([...to, c]); setTerm(""); }}>
                  Add
                </button>
              </li>
            ))}
        </ul>
      )}
      <Field label="Subject" required>
        <input className="wsx-input" value={subject} onChange={(e) => setSubject(e.target.value)} />
      </Field>
      <Field label="Message">
        <textarea className="wsx-textarea" style={{ minHeight: 150 }} value={body} onChange={(e) => setBody(e.target.value)} />
      </Field>
      <Field label="Send at">
        <input className="wsx-input" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
      </Field>
    </Modal>
  );
}

export function EmailDetailPage(): React.JSX.Element {
  const { id = "" } = useParams();
  const [e, setE] = useState<Lean | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    wsApi
      .email(id)
      .then(setE)
      .catch((x) => setError(errText(x)));
  }, [id]);
  if (error) return <div className="wsx-toast wsx-toast--error">{error}</div>;
  if (!e) return <div className="wsx-loading">Loading…</div>;
  return (
    <div>
      <PageHead icon={Mail} title={e.subject} sub={`To ${e.toSelf ? "me" : e.toName ? `${e.toName} <${e.to}>` : e.to}`} />
      <div className="wsx-cols">
        <Section icon={Mail} title="Details">
          <dl className="wsx-kv">
            <dt>Status</dt>
            <dd>
              <StatusBadge status={e.status} /> {e.lastError || e.statusReason}
            </dd>
            <dt>Planned</dt>
            <dd>{fmtWhen(e.sendAt) || "—"}</dd>
            <dt>Sent</dt>
            <dd>{fmtWhen(e.sentAt) || "—"}</dd>
            <dt>Attempts</dt>
            <dd>{e.attempts}</dd>
            <dt>Calendar invite</dt>
            <dd>{e.hasCalendarInvite ? "Attached" : "No"}</dd>
            {e.meetingId && (
              <>
                <dt>Meeting</dt>
                <dd>
                  <Link to={`/workspace/meetings/${e.meetingId}`}>Open meeting</Link>
                </dd>
              </>
            )}
          </dl>
          <p style={{ color: "#55627f", fontSize: 13 }}>"Sent" means the email provider accepted the message. Delivery to the inbox is not tracked.</p>
        </Section>
        <div>
          <EmailPreview subject={e.subject} html={e.html} banner="" />
        </div>
      </div>
    </div>
  );
}

/* ================================================================ documents */

export function DocumentsPage(): React.JSX.Element {
  return (
    <div>
      <PageHead icon={Folder} title="My Documents" />
      <div className="wsx-card wsx-blocked">
        <h2>Documents are not available yet</h2>
        <p>File uploads and PDF export are not part of this version of the Personal Workspace. Your notes, meetings and contacts can be exported from Settings → Privacy &amp; Security.</p>
      </div>
    </div>
  );
}

/* ================================================================ recipient (public) */

const ACTION_TEXT: Record<string, { title: string; ask: string; button: string; done: string }> = {
  optout: { title: "Stop emails", ask: "Do you want to stop receiving emails from {name}?", button: "Stop emails", done: "You will not receive further emails from {name}. Pending emails were cancelled." },
  reschedule: { title: "Request a new time", ask: "Ask {name} to find a new time for this meeting?", button: "Request a new time", done: "{name} was told you would like a new time." },
  decline: { title: "Decline meeting", ask: "Tell {name} you cannot attend this meeting?", button: "Decline", done: "{name} was told you will not attend." },
};

export function RecipientPage(): React.JSX.Element {
  const { token = "" } = useParams();
  const [info, setInfo] = useState<Lean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    wsApi
      .recipient(token)
      .then(setInfo)
      .catch((e) => setError(errText(e)));
  }, [token]);
  const t = info ? ACTION_TEXT[info.action] : null;
  const fill = (s: string) => s.replace("{name}", info?.sender ?? "the sender");
  return (
    <div className="wsx-public">
      <div className="wsx-public__box">
        <FockisMark size={40} />
        {error ? (
          <>
            <h1>Link not available</h1>
            <p>{error}</p>
          </>
        ) : !info || !t ? (
          <p>Loading…</p>
        ) : (
          <>
            <h1>{t.title}</h1>
            {info.meeting && (
              <p>
                <b>{info.meeting.title}</b>
                <br />
                {info.meeting.when}
              </p>
            )}
            <p>{fill(info.done ? t.done : t.ask)}</p>
            {!info.done && (
              <button
                type="button"
                className="wsx-btn wsx-btn--primary"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    setInfo(await wsApi.recipientConfirm(token));
                  } catch (e) {
                    setError(errText(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {t.button}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
