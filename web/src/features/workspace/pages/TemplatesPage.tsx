/**
 * TemplatesPage.tsx — "Email Templates": one tab per email type, a rich text
 * editor with dynamic-field chips, a live preview personalised with a real
 * contact from My Contacts (rendered by the server, never sent), and the
 * template's automatic settings. Templates are saved permanently.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  ArrowLeft,
  Bell,
  Bold,
  Building2,
  CalendarCheck,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  Eye,
  FilePlus2,
  Italic,
  Link2,
  List,
  ListOrdered,
  Mail,
  PenLine,
  RefreshCcw,
  RotateCcw,
  Send,
  Settings,
  Tag,
  Target,
  Trash2,
  Underline,
  UserRound,
  Users,
  Video,
  XCircle,
  Check as CheckIcon,
  CheckCircle2,
} from "lucide-react";

import { FeatureGate, useWs } from "../WorkspaceLayout";
import { Check, Confirm, EmailPreview, Field, Hint, Modal, Toggle } from "../wsParts";
import { VARIABLES, fmtDate, wsApi, wsError, type Contact, type Template } from "../wsApi";

const TABS: { key: string; label: string; icon: typeof Mail }[] = [
  { key: "thank_you", label: "Thank You", icon: Mail },
  { key: "confirmation", label: "Meeting Confirmation", icon: CalendarDays },
  { key: "reminder", label: "Reminder", icon: Bell },
  { key: "follow_up", label: "Follow-Up", icon: Send },
  { key: "cancellation", label: "Cancellation", icon: XCircle },
  { key: "rescheduling", label: "Reschedule", icon: RefreshCcw },
];

const CHIP_ICON: Record<string, typeof Mail> = {
  "contact.firstName": UserRound,
  "contact.fullName": Users,
  "contact.organization": Building2,
  "contact.title": Tag,
  "meeting.date": CalendarDays,
  "meeting.reason": Target,
  "nextMeeting.date": CalendarCheck,
  "nextMeeting.time": Clock,
  "nextMeeting.link": Video,
  "sender.signature": PenLine,
};

const WHEN: [string, string][] = [
  ["now", "Immediately after saving"],
  ["15m", "15 minutes after saving"],
  ["30m", "30 minutes after saving"],
  ["1h", "1 hour after saving"],
  ["tomorrow", "Tomorrow morning"],
];

const LANGS: [string, string][] = [
  ["en", "English"],
  ["fr", "French"],
  ["ht", "Haitian Creole"],
  ["es", "Spanish"],
];

type Settings = Template["settings"];
const DEFAULT_SETTINGS: Settings = { autoUse: true, includeMeeting: true, includeLink: true, combine: false, copyMe: false, when: "now", branding: true };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Template HTML → editor HTML: each {{…}} becomes an atomic chip. */
const toEditor = (html: string) => html.replace(/\{\{\s*([#/]?[^{}]*?)\s*\}\}/g, (m) => `<span class="wsx-var" contenteditable="false" data-var="1">${esc(m.replace(/\s+/g, " "))}</span>`);
/** Editor DOM → template HTML (chips back to plain {{…}} text). */
function fromEditor(el: HTMLElement): string {
  const c = el.cloneNode(true) as HTMLElement;
  c.querySelectorAll("span[data-var]").forEach((s) => s.replaceWith(document.createTextNode(s.textContent ?? "")));
  return c.innerHTML.replace(/&nbsp;/g, " ").trim();
}

interface Draft {
  id: string;
  system: boolean;
  name: string;
  subject: string;
  body: string;
  language: string;
  isDefault: boolean;
  settings: Settings;
}

export default function TemplatesPage(): React.JSX.Element {
  return (
    <FeatureGate feature="email_templates">
      <TemplatesInner />
    </FeatureGate>
  );
}

function TemplatesInner() {
  const { can, access } = useWs();
  const [tab, setTab] = useState("thank_you");
  const [view, setView] = useState<"edit" | "list">("edit");
  const [mine, setMine] = useState<Template[]>([]);
  const [system, setSystem] = useState<Template[]>([]);
  const [d, setD] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [code, setCode] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bigPreview, setBigPreview] = useState(false);
  const [remove, setRemove] = useState<Template | null>(null);
  const editor = useRef<HTMLDivElement>(null);
  const writable = can("email_templates");

  const open = useCallback((t: Template) => {
    setD({ id: t.id, system: t.system, name: t.system ? `My ${t.name}` : t.name, subject: t.subject, body: t.body, language: t.language, isDefault: t.system ? true : t.isDefault, settings: { ...DEFAULT_SETTINGS, ...(t.settings ?? {}) } });
    setDirty(false);
    setError(null);
    setView("edit");
  }, []);

  const load = useCallback(
    async (category: string, pick?: string) => {
      try {
        const r = await wsApi.templates(category);
        setMine(r.mine);
        setSystem(r.system);
        const lang = access?.me.language || "en";
        const chosen = (pick && [...r.mine, ...r.system].find((t) => t.id === pick)) || r.mine.find((t) => t.isDefault) || r.mine[0] || r.system.find((t) => t.language === lang) || r.system[0];
        if (chosen) open(chosen);
        else setD(null);
      } catch (e) {
        setError(wsError(e).message);
      }
    },
    [open, access?.me.language],
  );

  useEffect(() => {
    void load(tab);
  }, [tab, load]);

  // Put the template into the editor whenever another one is opened.
  const bodyKey = d ? `${d.id}:${code}` : "";
  useEffect(() => {
    if (editor.current && d && !code) editor.current.innerHTML = toEditor(d.body);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bodyKey]);

  const change = (p: Partial<Draft>) => {
    setD((x) => (x ? { ...x, ...p } : x));
    setDirty(true);
  };
  const sync = () => {
    if (editor.current) change({ body: fromEditor(editor.current) });
  };
  const cmd = (name: string, arg?: string) => {
    editor.current?.focus();
    document.execCommand(name, false, arg);
    sync();
  };
  const insertVar = (key: string) => {
    if (code || !editor.current) {
      change({ body: `${d?.body ?? ""}{{${key}}}` });
      return;
    }
    editor.current.focus();
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !editor.current.contains(sel.anchorNode)) {
      const r = document.createRange();
      r.selectNodeContents(editor.current);
      r.collapse(false);
      sel?.removeAllRanges();
      sel?.addRange(r);
    }
    document.execCommand("insertHTML", false, `${toEditor(`{{${key}}}`)}&nbsp;`);
    sync();
  };
  const addLink = () => {
    const url = window.prompt("Link address (https://…)", "https://");
    if (url && /^(https?:\/\/|mailto:)/i.test(url.trim())) cmd("createLink", url.trim());
  };

  /* ------------------------------------------------ live preview */
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [ci, setCi] = useState(0);
  const [meetingId, setMeetingId] = useState<string | null>(null);
  useEffect(() => {
    if (!can("contacts", false)) return;
    wsApi
      .contacts({ sort: "recent" })
      .then((r) => setContacts(r.items))
      .catch(() => setContacts([]));
  }, [can]);
  const contact = contacts[ci] ?? null;
  useEffect(() => {
    setMeetingId(null);
    if (!contact) return;
    wsApi
      .contact(contact.id)
      .then((r) => setMeetingId(r.previous?.[0]?.id ?? r.upcoming?.[0]?.id ?? null))
      .catch(() => setMeetingId(null));
  }, [contact]);

  const [preview, setPreview] = useState<{ subject: string; html: string; missing: string[]; unknown: string[]; joinButton: boolean } | null>(null);
  useEffect(() => {
    if (!d) return;
    const t = window.setTimeout(() => {
      wsApi
        .preview({ subject: d.subject, body: d.body, language: d.language, contactId: contact?.id, meetingId: meetingId ?? undefined })
        .then((r) => setPreview(r))
        .catch((e) => setPreview({ subject: d.subject, html: `<p>${esc(wsError(e).message)}</p>`, missing: [], unknown: [], joinButton: false }));
    }, 400);
    return () => window.clearTimeout(t);
  }, [d, contact, meetingId]);

  /* ------------------------------------------------ save */
  async function save(mode: "default" | "new" | "update") {
    if (!d) return;
    if (!d.name.trim()) return setError("Template name is required.");
    if (!d.subject.trim()) return setError("Subject is required.");
    setBusy(true);
    setError(null);
    try {
      const name = mode === "new" && [...mine].some((t) => t.name === d.name.trim()) ? `${d.name.trim()} (copy)` : d.name.trim();
      const t = await wsApi.saveTemplate({ id: mode === "new" ? undefined : d.id, mode: mode === "update" && d.isDefault ? "default" : mode, category: tab, name, subject: d.subject, body: d.body, language: d.language, settings: d.settings, isDefault: mode === "new" ? false : d.isDefault });
      setSaved(mode === "new" ? "Saved as a new template." : "Your changes are saved and will be used automatically.");
      await load(tab, t.id);
    } catch (e) {
      setError(wsError(e).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!saved) return;
    const t = window.setTimeout(() => setSaved(null), 5000);
    return () => window.clearTimeout(t);
  }, [saved]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const tabLabel = TABS.find((t) => t.key === tab)?.label ?? "";
  const chips = useMemo(() => VARIABLES.slice(0, 10), []);
  const linkWarn = d && /nextMeeting\.link/.test(d.body) && !/\{\{#if\s+nextMeeting\.(date|link)\}\}/.test(d.body);

  return (
    <div>
      <div className="wsx-head" style={{ alignItems: "flex-start" }}>
        <span className="wsx-head__icon" aria-hidden="true">
          <Mail />
        </span>
        <div className="wsx-head__text">
          <h1>Email Templates</h1>
          <p>Create, customize, and save reusable emails for your meetings.</p>
        </div>
        <div className="wsx-head__actions" style={{ minWidth: 0, flex: "0 1 590px" }}>
          {saved && (
            <div className="wsx-toast wsx-toast--ok" role="status" style={{ width: "100%" }}>
              <CheckCircle2 style={{ width: 34, height: 34, color: "#fff", background: "#1f9d4c", borderRadius: "50%" }} aria-hidden="true" />
              <span>
                <b style={{ display: "block", fontSize: 18, color: "#0c2461" }}>Template Saved</b>
                <span style={{ fontWeight: 500, color: "#17233f" }}>{saved}</span>
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="wsx-tpl-tabs" role="tablist" aria-label="Email type">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={tab === t.key ? "is-on" : ""}
            onClick={() => {
              if (dirty && !window.confirm("Leave without saving your changes?")) return;
              setTab(t.key);
            }}
          >
            <t.icon aria-hidden="true" />
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="wsx-toast wsx-toast--error" role="alert" style={{ marginBottom: 10 }}>
          {error}
        </div>
      )}

      {view === "list" ? (
        <section className="wsx-sec">
          <header className="wsx-sec__head">
            <Mail aria-hidden="true" />
            <h2>{tabLabel} Templates</h2>
          </header>
          <div className="wsx-sec__body">
            <h3 style={{ margin: "4px 0", color: "#0c2461" }}>My templates</h3>
            {mine.length ? (
              <ul className="wsx-list">
                {mine.map((t) => (
                  <li key={t.id}>
                    <div className="wsx-list__main">
                      <b>{t.name}</b> {t.isDefault && <span className="wsx-badge wsx-badge--blue">Default</span>}
                      <small>
                        {t.subject} · {LANGS.find(([k]) => k === t.language)?.[1]} · updated {fmtDate(t.updatedAt)}
                      </small>
                    </div>
                    <button type="button" className="wsx-btn wsx-btn--sm" onClick={() => open(t)}>
                      <PenLine /> Edit
                    </button>
                    {writable && (
                      <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label={`Delete ${t.name}`} onClick={() => setRemove(t)}>
                        <Trash2 />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p style={{ color: "#55627f" }}>You have not saved a {tabLabel.toLowerCase()} template yet. Start from one below.</p>
            )}
            <h3 style={{ margin: "14px 0 4px", color: "#0c2461" }}>Fockis templates</h3>
            <ul className="wsx-list">
              {system.map((t) => (
                <li key={t.id}>
                  <div className="wsx-list__main">
                    <b>{t.name}</b>
                    <small>
                      {t.subject} · {LANGS.find(([k]) => k === t.language)?.[1]}
                    </small>
                  </div>
                  <button type="button" className="wsx-btn wsx-btn--sm" onClick={() => open(t)}>
                    <Copy /> Use this
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : d ? (
        <>
          <div className="wsx-tpl">
            <div>
              <section className="wsx-sec">
                <header className="wsx-sec__head">
                  <PenLine aria-hidden="true" />
                  <h2>Edit: {tabLabel === "Thank You" ? "Thank You Email" : tabLabel}</h2>
                </header>
                <div className="wsx-sec__body">
                  <div className="wsx-grid wsx-tplrow1">
                    <Field label="Template Name" required>
                      <input className="wsx-input" value={d.name} disabled={!writable} onChange={(e) => change({ name: e.target.value })} />
                    </Field>
                    <div style={{ paddingBottom: 4 }}>
                      <Toggle label={<span style={{ fontWeight: 500 }}>Use as My Default Template</span>} checked={d.isDefault} disabled={!writable} onChange={(v) => change({ isDefault: v })} />
                      <Hint text="The default template is used automatically for every new meeting." />
                    </div>
                  </div>
                  <div className="wsx-grid wsx-tplrow2">
                    <Field label="Subject" required>
                      <input className="wsx-input" value={d.subject} disabled={!writable} onChange={(e) => change({ subject: e.target.value })} />
                    </Field>
                    <Field label="Language">
                      <select className="wsx-select" value={d.language} disabled={!writable} onChange={(e) => change({ language: e.target.value })}>
                        {LANGS.map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <div className="wsx-field" style={{ marginTop: 8 }}>
                    <span id="wsx-msg-label">
                      Message<span className="wsx-req"> *</span>
                    </span>
                    <div className="wsx-editor">
                      <div className="wsx-editor__bar" role="toolbar" aria-label="Formatting">
                        <button type="button" title="Bold" aria-label="Bold" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("bold")} disabled={code}>
                          <Bold />
                        </button>
                        <button type="button" title="Italic" aria-label="Italic" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("italic")} disabled={code}>
                          <Italic />
                        </button>
                        <button type="button" title="Underline" aria-label="Underline" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("underline")} disabled={code}>
                          <Underline />
                        </button>
                        <i aria-hidden="true" />
                        <button type="button" title="Bulleted list" aria-label="Bulleted list" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("insertUnorderedList")} disabled={code}>
                          <List />
                        </button>
                        <button type="button" title="Numbered list" aria-label="Numbered list" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("insertOrderedList")} disabled={code}>
                          <ListOrdered />
                        </button>
                        <i aria-hidden="true" />
                        <button type="button" title="Link" aria-label="Insert link" onMouseDown={(e) => e.preventDefault()} onClick={addLink} disabled={code}>
                          <Link2 />
                        </button>
                        <button type="button" title={code ? "Back to editor" : "Edit HTML"} aria-label="Edit HTML" aria-pressed={code} onClick={() => setCode((v) => !v)}>
                          <Code2 />
                        </button>
                        <i aria-hidden="true" />
                        <button type="button" title="Align left" aria-label="Align left" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("justifyLeft")} disabled={code}>
                          <AlignLeft />
                        </button>
                        <button type="button" title="Center" aria-label="Center" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("justifyCenter")} disabled={code}>
                          <AlignCenter />
                        </button>
                      </div>
                      {code ? (
                        <textarea className="wsx-editor__src" aria-labelledby="wsx-msg-label" value={d.body} disabled={!writable} onChange={(e) => change({ body: e.target.value })} />
                      ) : (
                        <div ref={editor} className="wsx-editor__area" contentEditable={writable} suppressContentEditableWarning role="textbox" aria-multiline="true" aria-labelledby="wsx-msg-label" onInput={sync} onBlur={sync} />
                      )}
                    </div>
                    {linkWarn && <div className="wsx-warn">Tip: wrap the meeting link in {"{{#if nextMeeting.link}} … {{/if}}"} so it only shows when a meeting is scheduled.</div>}
                    {preview?.unknown.length ? <div className="wsx-warn">Unknown fields: {preview.unknown.map((u) => `{{${u}}}`).join(", ")}</div> : null}
                  </div>

                  <h3 style={{ margin: "12px 0 6px", fontSize: 16, color: "#0c2461" }}>
                    Insert Dynamic Fields (Auto-Filled) <Hint text="Each field is replaced with the person's or meeting's real details when the email is sent." />
                  </h3>
                  <div className="wsx-fields">
                    {chips.map((v) => {
                      const Icon = CHIP_ICON[v.key] ?? Tag;
                      return (
                        <button key={v.key} type="button" className="wsx-chip" disabled={!writable} onMouseDown={(e) => e.preventDefault()} onClick={() => insertVar(v.key)}>
                          <Icon aria-hidden="true" />+ {v.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              <div className="wsx-howto">
                <span className="wsx-auto__ok" aria-hidden="true">
                  <CheckIcon />
                </span>
                <div>
                  <h3>How It Works</h3>
                  <ul>
                    <li>
                      <CheckIcon aria-hidden="true" /> Save your message once.
                    </li>
                    <li>
                      <CheckIcon aria-hidden="true" /> The person's name, meeting details, and meeting link are added automatically.
                    </li>
                    <li>
                      <CheckIcon aria-hidden="true" /> The same template will be used for future meetings until you edit it.
                    </li>
                  </ul>
                </div>
              </div>
            </div>

            <div>
              <section className="wsx-sec">
                <header className="wsx-sec__head">
                  <Eye aria-hidden="true" />
                  <h2>Live Preview – Auto-Personalized</h2>
                </header>
                <div className="wsx-sec__body">
                  <div className="wsx-previewbar">
                    <Field label="Preview for Contact">
                      <select className="wsx-select" value={contact?.id ?? ""} onChange={(e) => setCi(Math.max(0, contacts.findIndex((c) => c.id === e.target.value)))} disabled={!contacts.length}>
                        {!contacts.length && <option value="">No contacts yet</option>}
                        {contacts.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.fullName}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <button type="button" className="wsx-btn" aria-label="Previous contact" disabled={ci <= 0} onClick={() => setCi((i) => Math.max(0, i - 1))}>
                      <ChevronLeft />
                    </button>
                    <button type="button" className="wsx-btn" aria-label="Next contact" disabled={ci >= contacts.length - 1} onClick={() => setCi((i) => Math.min(contacts.length - 1, i + 1))}>
                      <ChevronRight />
                    </button>
                  </div>
                  {preview ? (
                    <EmailPreview subject={preview.subject} html={preview.html} join={preview.joinButton ? "" : null} banner="" note={preview.missing.length ? `Filled in when used with a meeting: ${preview.missing.join(", ")}` : undefined} />
                  ) : (
                    <p style={{ color: "#55627f" }}>Preparing preview…</p>
                  )}
                </div>
              </section>

              <section className="wsx-sec">
                <header className="wsx-sec__head">
                  <Settings aria-hidden="true" />
                  <h2>Template Settings</h2>
                </header>
                <div className="wsx-sec__body wsx-settings2">
                  <div>
                    <Check label={`Automatically use this template for all ${tabLabel.toLowerCase()} emails`} checked={d.settings.autoUse} disabled={!writable} onChange={(v) => change({ settings: { ...d.settings, autoUse: v } })} />
                    <Check label="Include meeting details (if scheduled)" checked={d.settings.includeMeeting} disabled={!writable} onChange={(v) => change({ settings: { ...d.settings, includeMeeting: v } })} />
                    <Check label="Include Fockis Meeting link (for online meetings)" checked={d.settings.includeLink} disabled={!writable} onChange={(v) => change({ settings: { ...d.settings, includeLink: v } })} />
                    {tab === "thank_you" && <Check label="Combine with meeting confirmation (single email)" checked={d.settings.combine} disabled={!writable} onChange={(v) => change({ settings: { ...d.settings, combine: v } })} />}
                    <Check label="Send a copy to me" checked={d.settings.copyMe} disabled={!writable} onChange={(v) => change({ settings: { ...d.settings, copyMe: v } })} />
                  </div>
                  <div>
                    <h4>
                      <Clock aria-hidden="true" /> When to Send
                    </h4>
                    <select className="wsx-select" aria-label="When to send" value={d.settings.when} disabled={!writable || !["thank_you", "follow_up"].includes(tab)} onChange={(e) => change({ settings: { ...d.settings, when: e.target.value } })}>
                      {WHEN.map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    {!["thank_you", "follow_up"].includes(tab) && <small style={{ color: "#55627f" }}>Sent at the time the meeting event happens.</small>}
                  </div>
                </div>
              </section>
              {!d.system && writable && (
                <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" onClick={async () => {
                  try {
                    await wsApi.restoreTemplate(d.id);
                    setSaved("The original Fockis wording was restored.");
                    await load(tab, d.id);
                  } catch (e) {
                    setError(wsError(e).message);
                  }
                }}>
                  <RotateCcw /> Restore original Fockis template
                </button>
              )}
            </div>
          </div>

          <div className="wsx-tpl-foot wsx-sticky-save">
            <button type="button" className="wsx-btn wsx-btn--big" onClick={() => setView("list")}>
              <ArrowLeft /> Back to Templates
            </button>
            <button type="button" className="wsx-btn wsx-btn--big" onClick={() => setBigPreview(true)} disabled={!preview}>
              <Eye /> Preview Email
            </button>
            <button type="button" className="wsx-btn wsx-btn--big" disabled={busy || !writable} onClick={() => void save("new")}>
              <FilePlus2 /> Save as New Template
            </button>
            <button type="button" className="wsx-btn wsx-btn--big wsx-btn--primary" disabled={busy || !writable} onClick={() => void save(d.isDefault ? "default" : "update")}>
              <CheckIcon />
              <span className="wsx-btn__stack">
                {busy ? "Saving…" : "Save Template"}
                <small>{d.isDefault ? "(Keep as My Default)" : "(Save my changes)"}</small>
              </span>
            </button>
          </div>
        </>
      ) : (
        <p>Loading templates…</p>
      )}

      {bigPreview && preview && (
        <Modal title="Email Preview" onClose={() => setBigPreview(false)}>
          <EmailPreview subject={preview.subject} html={preview.html} join={preview.joinButton ? "" : null} />
          <p style={{ color: "#55627f", fontSize: 13 }}>Preview only — no email is sent.</p>
        </Modal>
      )}
      {remove && (
        <Confirm
          title="Delete template"
          text={`Delete "${remove.name}"? Emails already scheduled keep their text.`}
          confirm="Delete"
          danger
          onClose={() => setRemove(null)}
          onYes={async () => {
            try {
              await wsApi.deleteTemplate(remove.id);
              setRemove(null);
              await load(tab);
              setView("list");
            } catch (e) {
              setError(wsError(e).message);
              setRemove(null);
            }
          }}
        />
      )}
    </div>
  );
}
