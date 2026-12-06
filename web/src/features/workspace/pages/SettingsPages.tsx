/**
 * SettingsPages.tsx — My Signature, Notifications, Preferences, Selection
 * Lists, Privacy & Security (export, drafts) and Subscription & Usage.
 */

import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, Bell, CheckSquare, Download, FileText, PenLine, Plus, Send, Settings, Trash2 } from "lucide-react";

import { PageHead, Toast, useWs } from "../WorkspaceLayout";
import { Check, Field, Section } from "../wsParts";
import { UsageBars } from "./WorkspacePages";
import { fmtDate, fmtWhen, wsApi, wsError, type Lean, type ListItem } from "../wsApi";

const errText = (e: unknown) => wsError(e).message;

/* ================================================================ signature */

const blankSig = { name: "My signature", fullName: "", title: "", organization: "", email: "", phone: "", website: "", text: "", isDefault: true };

export function SignaturePage(): React.JSX.Element {
  const { access } = useWs();
  const [rows, setRows] = useState<Lean[] | null>(null);
  const [v, setV] = useState<Lean>(blankSig);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const load = useCallback(() => {
    wsApi
      .signatures()
      .then((r) => {
        setRows(r);
        setV(r.find((x) => x.isDefault) ?? r[0] ?? { ...blankSig, fullName: access?.me.name ?? "", email: access?.me.email ?? "" });
      })
      .catch((e) => setMsg({ tone: "error", text: errText(e) }));
  }, [access?.me.name, access?.me.email]);
  useEffect(load, [load]);
  const save = async () => {
    try {
      const body = { name: v.name, fullName: v.fullName, title: v.title, organization: v.organization, email: v.email, phone: v.phone, website: v.website, text: v.text, isDefault: v.isDefault };
      if (v.id) await wsApi.updateSignature(v.id, body);
      else await wsApi.createSignature(body);
      setMsg({ tone: "ok", text: "Signature saved. It is added to your emails automatically." });
      load();
    } catch (e) {
      setMsg({ tone: "error", text: errText(e) });
    }
  };
  const f = (k: string, label: string, type = "text") => (
    <Field label={label}>
      <input className="wsx-input" type={type} value={v[k] ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
    </Field>
  );
  return (
    <div>
      <PageHead icon={PenLine} title="My Signature" sub="Added at the end of your emails through {{sender.signature}}." />
      {msg && <Toast text={msg.text} tone={msg.tone} onClose={() => setMsg(null)} />}
      {rows && rows.length > 1 && (
        <div className="wsx-tabs" style={{ marginTop: 10 }}>
          {rows.map((r) => (
            <button key={r.id} type="button" className={v.id === r.id ? "is-on" : ""} onClick={() => setV(r)}>
              {r.name} {r.isDefault ? "(default)" : ""}
            </button>
          ))}
          <button type="button" onClick={() => setV({ ...blankSig, isDefault: false })}>
            <Plus style={{ width: 14, height: 14 }} /> New
          </button>
        </div>
      )}
      <div className="wsx-cols" style={{ marginTop: 10 }}>
        <Section icon={PenLine} title="Signature">
          <div className="wsx-grid wsx-grid--2">
            {f("name", "Signature name")}
            {f("fullName", "Full name")}
            {f("title", "Position / Title")}
            {f("organization", "Organization")}
            {f("email", "Email", "email")}
            {f("phone", "Phone", "tel")}
          </div>
          {f("website", "Website (https://)", "url")}
          <Field label="Or write your own signature text" hint="When filled, this text is used instead of the fields above.">
            <textarea className="wsx-textarea" value={v.text ?? ""} onChange={(e) => setV({ ...v, text: e.target.value })} />
          </Field>
          <Check label="Use as my default signature" checked={Boolean(v.isDefault)} onChange={(x) => setV({ ...v, isDefault: x })} />
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button type="button" className="wsx-btn wsx-btn--primary" onClick={() => void save()}>
              Save signature
            </button>
            {v.id && (
              <button
                type="button"
                className="wsx-btn wsx-btn--danger"
                onClick={async () => {
                  if (!window.confirm("Delete this signature?")) return;
                  try {
                    await wsApi.deleteSignature(v.id);
                    load();
                  } catch (e) {
                    setMsg({ tone: "error", text: errText(e) });
                  }
                }}
              >
                <Trash2 /> Delete
              </button>
            )}
          </div>
        </Section>
        <Section icon={FileText} title="Preview">
          <div style={{ lineHeight: 1.5 }}>
            Best regards,
            <br />
            {v.text ? (
              <span style={{ whiteSpace: "pre-wrap" }}>{v.text}</span>
            ) : (
              <>
                <b>{v.fullName || access?.me.name}</b>
                {[v.title, v.organization].filter(Boolean).length > 0 && (
                  <>
                    <br />
                    {[v.title, v.organization].filter(Boolean).join(", ")}
                  </>
                )}
                {[v.email, v.phone].filter(Boolean).length > 0 && (
                  <>
                    <br />
                    {[v.email, v.phone].filter(Boolean).join(" · ")}
                  </>
                )}
                {v.website && /^https?:\/\//.test(v.website) && (
                  <>
                    <br />
                    {v.website.replace(/^https?:\/\//, "")}
                  </>
                )}
              </>
            )}
          </div>
        </Section>
      </div>
    </div>
  );
}

/* ================================================================ notifications + preferences */

const LANGS: [string, string][] = [
  ["en", "English"],
  ["fr", "French"],
  ["ht", "Haitian Creole"],
  ["es", "Spanish"],
];
const METHODS: [string, string][] = [
  ["in_person", "In person"],
  ["fockis_meeting", "Online – Fockis Meeting"],
  ["phone", "Phone call"],
  ["external_online", "External online meeting"],
  ["other", "Other"],
];
const OFFSETS: [number, string][] = [
  [10080, "7 days before"],
  [1440, "24 hours before"],
  [120, "2 hours before"],
  [60, "1 hour before"],
  [30, "30 minutes before"],
  [15, "15 minutes before"],
];

function usePrefs() {
  const [p, setP] = useState<Lean | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  useEffect(() => {
    wsApi
      .prefs()
      .then(setP)
      .catch((e) => setMsg({ tone: "error", text: errText(e) }));
  }, []);
  const save = async (patch: Lean) => {
    try {
      setP(await wsApi.savePrefs(patch));
      setMsg({ tone: "ok", text: "Preferences saved." });
    } catch (e) {
      setMsg({ tone: "error", text: errText(e) });
    }
  };
  return { p, setP, msg, setMsg, save };
}

export function NotificationsPage(): React.JSX.Element {
  const { p, setP, msg, setMsg, save } = usePrefs();
  return (
    <div>
      <PageHead icon={Bell} title="Notifications" sub="How Fockis tells you about reminders, failed emails and replies from your contacts." />
      {msg && <Toast text={msg.text} tone={msg.tone} onClose={() => setMsg(null)} />}
      {p && (
        <Section icon={Bell} title="Notify me">
          <Check label="In Fockis (bell icon)" checked={p.notifications?.inApp !== false} onChange={(v) => setP({ ...p, notifications: { ...p.notifications, inApp: v } })} />
          <Check label="By email (my own reminders)" checked={p.notifications?.email !== false} onChange={(v) => setP({ ...p, notifications: { ...p.notifications, email: v } })} />
          <button type="button" className="wsx-btn wsx-btn--primary" style={{ marginTop: 10 }} onClick={() => void save({ notifications: p.notifications })}>
            Save
          </button>
        </Section>
      )}
    </div>
  );
}

export function PreferencesPage(): React.JSX.Element {
  const { p, setP, msg, setMsg, save } = usePrefs();
  const zones = (() => {
    try {
      return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
    } catch {
      return [];
    }
  })();
  const md = p?.meetingDefaults ?? {};
  const setMd = (patch: Lean) => setP({ ...p, meetingDefaults: { ...md, ...patch } });
  return (
    <div>
      <PageHead icon={Settings} title="Preferences" sub="Defaults used for new meeting records and emails." />
      {msg && <Toast text={msg.text} tone={msg.tone} onClose={() => setMsg(null)} />}
      {p && (
        <div className="wsx-cols" style={{ marginTop: 10 }}>
          <Section icon={Settings} title="Language & Time Zone">
            <div className="wsx-grid wsx-grid--2">
              <Field label="Workspace language">
                <select className="wsx-select" value={p.language} onChange={(e) => setP({ ...p, language: e.target.value })}>
                  {LANGS.map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Default email language">
                <select className="wsx-select" value={p.emailLanguage} onChange={(e) => setP({ ...p, emailLanguage: e.target.value })}>
                  {LANGS.map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Time zone">
              {zones.length ? (
                <select className="wsx-select" value={p.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone} onChange={(e) => setP({ ...p, timezone: e.target.value })}>
                  {zones.map((z) => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </select>
              ) : (
                <input className="wsx-input" value={p.timezone} onChange={(e) => setP({ ...p, timezone: e.target.value })} />
              )}
            </Field>
          </Section>
          <Section icon={CheckSquare} title="New Meeting Defaults">
            <div className="wsx-grid wsx-grid--2">
              <Field label="Form">
                <select className="wsx-select" value={md.mode ?? "quick"} onChange={(e) => setMd({ mode: e.target.value })}>
                  <option value="quick">Quick</option>
                  <option value="detailed">Detailed</option>
                </select>
              </Field>
              <Field label="Duration (minutes)">
                <input className="wsx-input" type="number" min={5} max={1440} value={md.durationMin ?? 60} onChange={(e) => setMd({ durationMin: Number(e.target.value) })} />
              </Field>
              <Field label="Method">
                <select className="wsx-select" value={md.method ?? "in_person"} onChange={(e) => setMd({ method: e.target.value })}>
                  {METHODS.map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Send thank you email">
                <select className="wsx-select" value={md.thankYouWhen ?? "now"} onChange={(e) => setMd({ thankYouWhen: e.target.value })}>
                  <option value="now">Immediately after saving</option>
                  <option value="15m">15 minutes after saving</option>
                  <option value="30m">30 minutes after saving</option>
                  <option value="1h">1 hour after saving</option>
                  <option value="tomorrow">Tomorrow morning</option>
                </select>
              </Field>
            </div>
            <Check label="Save new people to My Contacts automatically" checked={md.autoSaveContacts !== false} onChange={(v) => setMd({ autoSaveContacts: v })} />
            <b style={{ display: "block", marginTop: 6, color: "#0c2461" }}>Remind me before meetings</b>
            {OFFSETS.map(([m, l]) => (
              <Check key={m} label={l} checked={(md.reminderOffsets ?? []).includes(m)} onChange={(v) => setMd({ reminderOffsets: v ? [...(md.reminderOffsets ?? []), m].slice(0, 5) : (md.reminderOffsets ?? []).filter((x: number) => x !== m) })} />
            ))}
          </Section>
          <button type="button" className="wsx-btn wsx-btn--primary" onClick={() => void save({ language: p.language, emailLanguage: p.emailLanguage, timezone: p.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone, meetingDefaults: md })}>
            Save preferences
          </button>
        </div>
      )}
    </div>
  );
}

/* ================================================================ lists */

const LIST_LABEL: Record<string, string> = {
  meeting_reasons: "Meeting reasons",
  meeting_outcomes: "Meeting outcomes",
  actions: "Actions",
  contact_categories: "Contact categories",
  task_categories: "Task categories",
  note_categories: "Note categories",
};

export function ListsPage(): React.JSX.Element {
  const [lists, setLists] = useState<Record<string, ListItem[]>>({});
  const [which, setWhich] = useState("meeting_reasons");
  const [label, setLabel] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const load = useCallback(() => {
    wsApi
      .lists(true)
      .then(setLists)
      .catch((e) => setMsg({ tone: "error", text: errText(e) }));
  }, []);
  useEffect(load, [load]);
  const items = lists[which] ?? [];
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) setMsg({ tone: "ok", text: ok });
      load();
    } catch (e) {
      setMsg({ tone: "error", text: errText(e) });
    }
  };
  const move = (i: number, d: number) => {
    const keys = items.map((x) => x.key);
    const j = i + d;
    if (j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j], keys[i]];
    void run(() => wsApi.reorderList(which, keys));
  };
  return (
    <div>
      <PageHead icon={CheckSquare} title="Selection Lists" sub="Add your own choices or hide the ones you never use. Past records keep their original wording." />
      {msg && <Toast text={msg.text} tone={msg.tone} onClose={() => setMsg(null)} />}
      <div className="wsx-tabs" style={{ marginTop: 10 }}>
        {Object.entries(LIST_LABEL).map(([k, v]) => (
          <button key={k} type="button" className={which === k ? "is-on" : ""} onClick={() => setWhich(k)}>
            {v}
          </button>
        ))}
      </div>
      <Section icon={CheckSquare} title={LIST_LABEL[which]}>
        <form
          className="wsx-toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            if (label.trim()) void run(() => wsApi.saveListItem(which, { label: label.trim() }), "Choice added.").then(() => setLabel(""));
          }}
        >
          <input className="wsx-input wsx-grow" aria-label="New choice" placeholder="New choice" value={label} onChange={(e) => setLabel(e.target.value)} />
          <button type="submit" className="wsx-btn">
            <Plus /> Add
          </button>
        </form>
        <ul className="wsx-list">
          {items.map((it, i) => (
            <li key={it.key}>
              <div className="wsx-list__main">
                <b style={{ opacity: it.active === false ? 0.5 : 1 }}>{it.label}</b>
                <small>{it.source === "user" ? "My choice" : it.source === "admin" ? "Fockis" : "Standard"}</small>
              </div>
              <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label="Move up" onClick={() => move(i, -1)} disabled={i === 0}>
                <ArrowUp />
              </button>
              <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label="Move down" onClick={() => move(i, 1)} disabled={i === items.length - 1}>
                <ArrowDown />
              </button>
              <Check label="Shown" checked={it.active !== false} onChange={(v) => void run(() => wsApi.saveListItem(which, { key: it.key, label: it.label, active: v }))} />
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

/* ================================================================ privacy */

export function PrivacyPage(): React.JSX.Element {
  const [drafts, setDrafts] = useState<Lean[] | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const load = useCallback(() => {
    wsApi
      .drafts()
      .then(setDrafts)
      .catch((e) => setMsg({ tone: "error", text: errText(e) }));
  }, []);
  useEffect(load, [load]);
  const exportAll = async () => {
    try {
      const data = await wsApi.exportAll();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      a.download = `fockis-workspace-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      setMsg({ tone: "error", text: errText(e) });
    }
  };
  return (
    <div>
      <PageHead icon={FileText} title="Privacy & Security" sub="Your workspace is private. Fockis administrators see usage counts and email delivery status, never your notes or messages." />
      {msg && <Toast text={msg.text} tone={msg.tone} onClose={() => setMsg(null)} />}
      <div className="wsx-cols" style={{ marginTop: 10 }}>
        <Section icon={Download} title="Export My Data">
          <p style={{ marginTop: 0 }}>Download your notes, contacts, meetings, tasks, reminders and email history as a JSON file.</p>
          <button type="button" className="wsx-btn wsx-btn--primary" onClick={() => void exportAll()}>
            <Download /> Export everything
          </button>
        </Section>
        <Section icon={FileText} title="Saved Drafts">
          {!drafts ? (
            <p>Loading…</p>
          ) : !drafts.length ? (
            <p style={{ margin: 0, color: "#55627f" }}>No saved drafts.</p>
          ) : (
            <ul className="wsx-list">
              {drafts.map((d) => (
                <li key={d.id}>
                  <div className="wsx-list__main">
                    {d.kind === "meeting" ? <Link to={`/workspace/meetings/new?draft=${d.id}`}>{d.title || "Meeting record"}</Link> : <b>{d.title || d.kind}</b>}
                    <small>
                      Saved {fmtWhen(d.updatedAt)} · kept until {fmtDate(d.expiresAt)}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="wsx-btn wsx-btn--sm wsx-btn--ghost"
                    aria-label="Delete draft"
                    onClick={async () => {
                      try {
                        await wsApi.deleteDraft(d.id);
                        load();
                      } catch (e) {
                        setMsg({ tone: "error", text: errText(e) });
                      }
                    }}
                  >
                    <Trash2 />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}

/* ================================================================ subscription */

export function SubscriptionUsagePage(): React.JSX.Element {
  const { access } = useWs();
  if (!access) return <div className="wsx-loading">Loading…</div>;
  const s = access.subscription;
  return (
    <div>
      <PageHead icon={Send} title="Subscription & Usage" sub="Your Fockis plan and what you have used in the Personal Workspace." />
      <div className="wsx-cols">
        <Section icon={Send} title="My Plan">
          <dl className="wsx-kv">
            <dt>Plan</dt>
            <dd>{s.plan}</dd>
            <dt>Status</dt>
            <dd style={{ textTransform: "capitalize" }}>{s.status.toLowerCase().replace(/_/g, " ")}</dd>
            {s.periodEnd && (
              <>
                <dt>{s.cancelAtPeriodEnd ? "Ends" : "Renews"}</dt>
                <dd>{fmtDate(s.periodEnd)}</dd>
              </>
            )}
            {access.trial && (
              <>
                <dt>Trial</dt>
                <dd>
                  {access.trial.days} days{access.trial.startedAt ? ` from ${fmtDate(access.trial.startedAt)}` : " (starts the first time you save)"}
                </dd>
              </>
            )}
            {access.freeActivities && (
              <>
                <dt>Free activities</dt>
                <dd>
                  {access.freeActivities.used} of {access.freeActivities.allowed} used
                </dd>
              </>
            )}
          </dl>
          <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
            <Link className="wsx-btn wsx-btn--primary" to="/subscriptions/plans?returnTo=/workspace/settings/subscription">
              See plans
            </Link>
            <Link className="wsx-btn" to="/subscriptions">
              Manage subscription
            </Link>
          </div>
        </Section>
        <Section icon={CheckSquare} title="Features">
          <ul className="wsx-list">
            {Object.entries(access.features).map(([k, f]) => (
              <li key={k}>
                <div className="wsx-list__main">
                  <b>{f.label}</b>
                  {!f.canWrite && f.message && <small>{f.message}</small>}
                </div>
                <span className={`wsx-badge wsx-badge--${f.canWrite ? "green" : f.subscriptionRequired ? "amber" : "gray"}`}>{f.canWrite ? "Included" : f.subscriptionRequired ? "Subscription" : f.canView ? "View only" : "Not available"}</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
      <Section icon={CheckSquare} title="Usage">
        <UsageBars usage={access.usage} />
      </Section>
    </div>
  );
}
