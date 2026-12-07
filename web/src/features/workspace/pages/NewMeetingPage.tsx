/**
 * NewMeetingPage.tsx — "New Meeting Record": one form, one Save button.
 * The server performs the whole workflow (contact, record, tasks, Fockis
 * Meeting, emails, reminders) and reports each step. Nothing is sent from the
 * browser. Work is kept on this device while typing, saved as a server draft
 * on request or when a subscription is required, and never lost on errors.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  BarChart3,
  Building2,
  CalendarCheck,
  CalendarDays,
  CalendarPlus,
  Check as CheckIcon,
  CheckSquare,
  Clock,
  Eye,
  FileText,
  Hourglass,
  Info,
  Mail,
  MailCheck,
  MessagesSquare,
  Phone,
  Save,
  Target,
  UserRound,
  Users,
  Video,
  AlertTriangle,
  Plus,
  Trash2,
} from "lucide-react";

import { useWs } from "../WorkspaceLayout";
import { Check, ConflictDialog, EmailPreview, Field, Hint, Modal, Radio, Section, SubscriptionDialog, Toggle } from "../wsParts";
import { METHOD_LABEL, browserZone, fmtDate, fmtTime, localToIso, newKey, validZone, wsApi, wsError, zoneOptions, type Contact, type ListItem, type Template, type WsError } from "../wsApi";

/* ------------------------------------------------------------------ state */

interface Extra {
  firstName: string;
  lastName: string;
  email: string;
  agreed: boolean;
}

export interface MeetingForm {
  mode: "quick" | "detailed";
  contactId: string | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  organization: string;
  title: string;
  language: string;
  extra: Extra[];
  saveContact: boolean;
  agreedEmails: boolean;
  allowReminders: boolean;
  allowFollowUp: boolean;
  date: string;
  time: string;
  durationMin: number;
  timezone: string;
  /** Fockis Meeting capacity for this meeting (host included). Kept as typed. */
  maxParticipants: string;
  method: string;
  location: string;
  phoneInstructions: string;
  externalLink: string;
  reason: string;
  reasonOther: string;
  outcome: string;
  outcomeOther: string;
  actions: string[];
  actionOther: string;
  notes: string;
  agreements: string;
  decisions: string;
  observations: string;
  followUp: "yes" | "no" | "waiting" | "later";
  fuDate: string;
  fuTime: string;
  fuDuration: number;
  fuMethod: string;
  /** Capacity of the follow-up Fockis Meeting (host included). Kept as typed. */
  fuMax: string;
  fuPurpose: string;
  fuLocation: string;
  fuConfirm: boolean;
  fuRemMe: number[];
  fuRemContact: number[];
  contactLater: string;
  tySend: boolean;
  tyTemplateId: string;
  tyWhen: string;
  tyCustomAt: string;
  tyCombine: boolean;
  tyCopyMe: boolean;
  tyLang: boolean;
  tySignature: boolean;
}

const pad = (n: number) => String(n).padStart(2, "0");
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const nowTime = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() < 30 ? 0 : 30, 0, 0);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function blank(tz: string): MeetingForm {
  return {
    mode: "quick",
    contactId: null,
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    organization: "",
    title: "",
    language: "",
    extra: [],
    saveContact: true,
    agreedEmails: false,
    allowReminders: false,
    allowFollowUp: false,
    date: today(),
    time: nowTime(),
    durationMin: 60,
    timezone: tz,
    maxParticipants: "",
    method: "in_person",
    location: "",
    phoneInstructions: "",
    externalLink: "",
    reason: "",
    reasonOther: "",
    outcome: "",
    outcomeOther: "",
    actions: [],
    actionOther: "",
    notes: "",
    agreements: "",
    decisions: "",
    observations: "",
    followUp: "no",
    fuDate: "",
    fuTime: "10:00",
    fuDuration: 60,
    fuMethod: "fockis_meeting",
    fuMax: "",
    fuPurpose: "",
    fuLocation: "",
    fuConfirm: true,
    fuRemMe: [1440],
    fuRemContact: [],
    contactLater: "",
    tySend: true,
    tyTemplateId: "",
    tyWhen: "now",
    tyCustomAt: "",
    tyCombine: true,
    tyCopyMe: false,
    tyLang: true,
    tySignature: true,
  };
}

const LOCAL_KEY = "ws.meetingForm";
const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];
const durLabel = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : m === 60 ? "1 hour" : `${m / 60} hours`);
const WHEN: [string, string][] = [
  ["now", "Immediately after saving"],
  ["15m", "15 minutes after saving"],
  ["30m", "30 minutes after saving"],
  ["1h", "1 hour after saving"],
  ["tomorrow", "Tomorrow morning (9:00)"],
  ["custom", "At a date and time I choose"],
];
const TIMES = Array.from({ length: 48 }, (_, i) => `${pad(Math.floor(i / 2))}:${i % 2 ? "30" : "00"}`);
const timeLabel = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  const d = new Date(2000, 0, 1, h, m);
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
};

/* ------------------------------------------------------------------ page */

export default function NewMeetingPage(): React.JSX.Element {
  const { access, can, reload } = useWs();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // The person's chosen zone, otherwise this device's zone (never a blanket UTC).
  const tz = validZone(access?.me.timezone) || browserZone();
  const [f, setF] = useState<MeetingForm>(() => blank(tz));
  const [lists, setLists] = useState<Record<string, ListItem[]>>({});
  const [templates, setTemplates] = useState<Template[]>([]);
  const [idemKey, setIdemKey] = useState(newKey);
  const [draftId, setDraftId] = useState<string | null>(params.get("draft"));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error" | "info"; text: string } | null>(null);
  const [subErr, setSubErr] = useState<WsError | null>(null);
  const [conflict, setConflict] = useState<WsError | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [restore, setRestore] = useState<MeetingForm | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const loaded = useRef(false);
  const zoneTouched = useRef(false);
  const [capacity, setCapacity] = useState<{ max: number | null; source: string | null } | null>(null);

  useEffect(() => {
    wsApi
      .capacityPolicy()
      .then((p) => setCapacity({ max: p.max, source: p.source }))
      .catch(() => undefined);
  }, []);

  // The saved preference arrives after the first render: use it unless the
  // person already picked a zone or a draft was restored.
  useEffect(() => {
    const saved = validZone(access?.me.timezone);
    if (saved && !zoneTouched.current && !loaded.current) setF((x) => (x.timezone === saved ? x : { ...x, timezone: saved }));
  }, [access?.me.timezone]);

  const set = useCallback(<K extends keyof MeetingForm>(k: K, v: MeetingForm[K]) => setF((x) => ({ ...x, [k]: v })), []);
  const patch = useCallback((p: Partial<MeetingForm>) => setF((x) => ({ ...x, ...p })), []);

  /* --------------------------------------------------- initial data */
  useEffect(() => {
    wsApi.lists().then(setLists).catch(() => setLists({}));
    if (can("thank_you_emails", false) || can("email_templates", false))
      wsApi
        .templates("thank_you")
        .then((r) => setTemplates([...r.mine, ...r.system]))
        .catch(() => setTemplates([]));
    wsApi
      .prefs()
      .then((p) => {
        if (loaded.current) return;
        const md = p?.meetingDefaults ?? {};
        setF((x) => ({
          ...x,
          mode: md.mode === "detailed" ? "detailed" : x.mode,
          durationMin: Number(md.durationMin) || x.durationMin,
          method: md.method === "fockis_meeting" && !can("fockis_meeting", false) ? x.method : md.method || x.method,
          saveContact: md.autoSaveContacts !== false,
          tyWhen: md.thankYouWhen || x.tyWhen,
          fuRemMe: Array.isArray(md.reminderOffsets) && md.reminderOffsets.length ? md.reminderOffsets : x.fuRemMe,
        }));
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A draft (from the URL, or the one kept before checkout) or the local copy.
  useEffect(() => {
    let id = params.get("draft");
    if (!id) {
      try {
        const pending = JSON.parse(sessionStorage.getItem("ws.pendingDraft") || "null");
        if (pending?.id && Date.now() - pending.at < 86_400_000) id = pending.id;
      } catch {
        /* ignore */
      }
    }
    if (id) {
      wsApi
        .draft(id)
        .then((d) => {
          if (d?.data) {
            loaded.current = true;
            setF((x) => ({ ...x, ...(d.data as Partial<MeetingForm>) }));
            setDraftId(d.id);
            setMsg({ tone: "info", text: "Your saved draft was restored. Review it and press Save Meeting Record." });
          }
        })
        .catch(() => undefined)
        .finally(() => {
          try {
            sessionStorage.removeItem("ws.pendingDraft");
          } catch {
            /* ignore */
          }
        });
      return;
    }
    try {
      const local = JSON.parse(localStorage.getItem(LOCAL_KEY) || "null");
      if (local?.form && Date.now() - local.at < 7 * 86_400_000 && (local.form.firstName || local.form.notes)) setRestore(local.form);
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep a copy on this device while typing (survives a lost connection).
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        if (f.firstName || f.notes || f.email) localStorage.setItem(LOCAL_KEY, JSON.stringify({ at: Date.now(), form: f }));
      } catch {
        /* storage full or blocked */
      }
    }, 600);
    return () => window.clearTimeout(t);
  }, [f]);

  // Default thank-you template.
  useEffect(() => {
    if (f.tyTemplateId || !templates.length) return;
    const def = templates.find((t) => !t.system && t.isDefault) ?? templates.find((t) => !t.system) ?? templates.find((t) => t.language === (access?.me.language || "en")) ?? templates[0];
    if (def) set("tyTemplateId", def.id);
  }, [templates, f.tyTemplateId, set, access?.me.language]);

  /* --------------------------------------------------- contact search */
  const [sugg, setSugg] = useState<Contact[]>([]);
  const [suggOpen, setSuggOpen] = useState(false);
  const [lookup, setLookup] = useState<Contact | null>(null);
  useEffect(() => {
    if (f.contactId || f.firstName.trim().length < 2 || !can("contacts", false)) {
      setSugg([]);
      return;
    }
    const t = window.setTimeout(() => {
      wsApi
        .contacts({ q: `${f.firstName} ${f.lastName}`.trim().split(" ")[0] })
        .then((r) => setSugg(r.items.slice(0, 6)))
        .catch(() => setSugg([]));
    }, 300);
    return () => window.clearTimeout(t);
  }, [f.firstName, f.lastName, f.contactId, can]);

  useEffect(() => {
    if (f.contactId || (!f.email && !f.phone) || !can("contacts", false)) {
      setLookup(null);
      return;
    }
    const t = window.setTimeout(() => {
      wsApi
        .lookup(f.email, f.phone)
        .then((r) => setLookup(r.byEmail[0] ?? r.byPhone[0] ?? null))
        .catch(() => setLookup(null));
    }, 500);
    return () => window.clearTimeout(t);
  }, [f.email, f.phone, f.contactId, can]);

  const useContact = useCallback(
    async (c: Contact) => {
      setSuggOpen(false);
      setLookup(null);
      patch({ contactId: c.id, firstName: c.firstName, lastName: c.lastName, email: c.email, phone: c.phone, organization: c.organization, title: c.title, language: c.language });
      if (c.email) {
        try {
          const cons = await wsApi.consents(c.email);
          patch({ agreedEmails: cons.thank_you?.status === "granted", allowReminders: cons.reminders?.status === "granted", allowFollowUp: cons.follow_up?.status === "granted" });
        } catch {
          /* consents unavailable */
        }
      }
    },
    [patch],
  );

  /* --------------------------------------------------- derived */
  // Date + time are read in the meeting's time zone (same rule as the server).
  const startsIso = useMemo(() => localToIso(f.date, f.time, f.timezone), [f.date, f.time, f.timezone]);
  const future = startsIso ? new Date(startsIso).getTime() > Date.now() : false;
  const fuIso = useMemo(() => (f.followUp === "yes" ? localToIso(f.fuDate, f.fuTime, f.timezone) : null), [f.followUp, f.fuDate, f.fuTime, f.timezone]);
  const fullName = [f.firstName, f.lastName].filter(Boolean).join(" ");
  const label = (list: string, key: string, other?: string) => (key === "other" ? other || "Other" : (lists[list] ?? []).find((x) => x.key === key)?.label ?? "");
  const reasonLabel = label("meeting_reasons", f.reason, f.reasonOther);
  const outcomeLabel = label("meeting_outcomes", f.outcome, f.outcomeOther);
  const tpl = templates.find((t) => t.id === f.tyTemplateId) ?? null;
  const thankYouOn = f.tySend && can("thank_you_emails", false);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim());
  const onlineNext = f.followUp === "yes" && f.fuMethod === "fockis_meeting";
  const onlineNow = f.method === "fockis_meeting" && future;
  const whenLabel = WHEN.find(([k]) => k === f.tyWhen)?.[1] ?? "";

  /* --------------------------------------------------- preview */
  const [preview, setPreview] = useState<{ subject: string; html: string; joinButton: boolean; missing: string[] } | null>(null);
  useEffect(() => {
    if (!tpl || !thankYouOn) {
      setPreview(null);
      return;
    }
    const t = window.setTimeout(() => {
      wsApi
        .preview({
          subject: tpl.subject,
          body: tpl.body,
          language: f.tyLang && f.language ? f.language : undefined,
          signatureId: f.tySignature ? undefined : "none",
          contact: { firstName: f.firstName, lastName: f.lastName, email: f.email, organization: f.organization, title: f.title },
          meeting: { startsAt: startsIso, timezone: f.timezone, method: f.method, reason: reasonLabel, location: f.location },
          nextMeeting: onlineNext || (f.followUp === "yes" && fuIso) ? { startsAt: fuIso, timezone: f.timezone, method: f.fuMethod, location: f.fuLocation } : undefined,
        })
        .then((r) => setPreview({ subject: r.subject, html: r.html, joinButton: r.joinButton && f.tyCombine, missing: r.missing }))
        .catch(() => setPreview(null));
    }, 450);
    return () => window.clearTimeout(t);
  }, [tpl, thankYouOn, f.firstName, f.lastName, f.email, f.organization, f.title, f.language, f.tyLang, f.tySignature, f.tyCombine, startsIso, f.timezone, f.method, reasonLabel, f.location, onlineNext, f.followUp, fuIso, f.fuMethod, f.fuLocation]);

  /* --------------------------------------------------- workflow list */
  const workflow: { text: string; on: boolean }[] = [
    f.contactId ? { text: "Existing contact will be linked (empty details filled in).", on: true } : { text: f.saveContact ? "Contact will be saved to My Contacts." : "Contact will not be saved to My Contacts.", on: f.saveContact && can("contacts") },
    { text: "Meeting record and notes will be saved.", on: true },
    f.actions.length && !f.actions.includes("no_action_required") ? { text: `${f.actions.length} action${f.actions.length > 1 ? "s" : ""} will be added to My Tasks.`, on: can("tasks") } : null,
    {
      text: !thankYouOn ? "No thank you email will be sent." : !emailOk ? "Thank you email needs the person's email address." : !f.agreedEmails ? "Thank you email needs the person's permission." : f.tyWhen === "now" ? "Thank you email will be sent automatically." : `Thank you email will be sent ${whenLabel.toLowerCase()}.`,
      on: thankYouOn && emailOk && f.agreedEmails,
    },
    onlineNext || onlineNow ? { text: can("fockis_meeting") ? "Fockis Meeting link will be included (if scheduled)." : "Fockis Meeting is not available on your account.", on: can("fockis_meeting") } : { text: "Fockis Meeting link will be included (if scheduled).", on: false },
    { text: f.followUp === "yes" || f.followUp === "waiting" ? "Reminders will be sent based on your settings." : "No reminders are needed for this record.", on: (f.followUp === "yes" && (f.fuRemMe.length > 0 || f.fuRemContact.length > 0)) || (f.followUp === "waiting" && Boolean(f.contactLater)) },
  ].filter(Boolean) as { text: string; on: boolean }[];

  /* --------------------------------------------------- save */
  function validate(): string | null {
    if (!f.contactId && !f.firstName.trim()) return "Enter the person's first name.";
    if (f.email && !emailOk) return `"${f.email}" is not a valid email address.`;
    if (!startsIso) return "Choose the meeting date and time.";
    if (f.reason === "other" && !f.reasonOther.trim()) return "Describe the meeting reason.";
    if (f.method === "external_online" && f.externalLink && !/^https:\/\//i.test(f.externalLink)) return "The meeting link must start with https://.";
    if (f.followUp === "yes" && (!fuIso || new Date(fuIso).getTime() <= Date.now())) return `Choose a future date and time for the next meeting (${f.timezone}).`;
    if (onlineNext && can("fockis_meeting", false)) {
      const err = capacityProblem(f.fuMax, capacity);
      if (err) return `Next meeting: ${err}`;
    }
    if (onlineNow && can("fockis_meeting", false)) {
      const err = capacityProblem(f.maxParticipants, capacity);
      if (err) return err;
    }
    if (thankYouOn && !emailOk && !f.contactId) return "A thank you email needs the person's email address — add it or turn the email off.";
    if (thankYouOn && !f.agreedEmails) return 'Check "Person agreed to receive emails" or turn the thank you email off.';
    if (f.tyWhen === "custom" && thankYouOn && !f.tyCustomAt) return "Choose when to send the thank you email.";
    for (const x of f.extra) if (x.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.email)) return `"${x.email}" is not a valid email address.`;
    return null;
  }

  function body(chosenId: string | null) {
    const consent = { thank_you: f.agreedEmails, confirmation: f.agreedEmails, reminders: f.allowReminders, follow_up: f.allowFollowUp };
    const actionList = (lists.actions ?? []).filter((a) => f.actions.includes(a.key));
    return {
      idemKey,
      draftId,
      form: f,
      autoSaveContacts: f.saveContact,
      consentMethod: "verbal",
      participants: [
        { contactId: f.contactId, firstName: f.firstName.trim(), lastName: f.lastName.trim(), email: f.email.trim(), phone: f.phone.trim(), organization: f.organization.trim(), title: f.title.trim(), language: f.language, chosenContactId: chosenId ?? undefined, consent },
        ...f.extra.filter((x) => x.firstName.trim()).map((x) => ({ firstName: x.firstName.trim(), lastName: x.lastName.trim(), email: x.email.trim(), consent: { thank_you: x.agreed, confirmation: x.agreed } })),
      ],
      meeting: {
        date: f.date,
        time: f.time,
        timezone: f.timezone,
        durationMin: f.durationMin,
        method: f.method,
        maxParticipants: onlineNow && /^\d+$/.test((f.maxParticipants ?? "").trim()) ? Number(f.maxParticipants) : undefined,
        location: f.location,
        phoneInstructions: f.phoneInstructions,
        externalLink: f.externalLink,
        reason: f.reason,
        reasonOther: f.reasonOther,
        outcome: f.outcome,
        outcomeOther: f.outcomeOther,
        notes: f.notes,
        agreements: f.agreements,
        decisions: f.decisions,
        observations: f.observations,
      },
      actions: actionList.map((a) => ({ key: a.key, label: a.key === "other" ? f.actionOther || "Other" : a.label, createTask: a.key !== "no_action_required" && can("tasks") })),
      followUp: {
        answer: f.followUp,
        date: f.fuDate,
        time: f.fuTime,
        timezone: f.timezone,
        durationMin: f.fuDuration,
        method: f.fuMethod,
        maxParticipants: onlineNext && /^\d+$/.test((f.fuMax ?? "").trim()) ? Number(f.fuMax) : undefined,
        purpose: f.fuPurpose,
        location: f.fuLocation,
        confirmation: { send: f.fuConfirm && f.agreedEmails },
        reminders: { me: f.fuRemMe, contact: f.allowReminders ? f.fuRemContact : [] },
        contactLaterAt: f.followUp === "waiting" && f.contactLater ? new Date(`${f.contactLater}T09:00`).toISOString() : null,
      },
      thankYou: {
        send: thankYouOn,
        templateId: f.tyTemplateId || undefined,
        when: f.tyWhen,
        customAt: f.tyWhen === "custom" && f.tyCustomAt ? new Date(f.tyCustomAt).toISOString() : null,
        combine: f.tyCombine,
        copyMe: f.tyCopyMe,
        useContactLanguage: f.tyLang,
        signatureId: f.tySignature ? undefined : "none",
      },
    };
  }

  async function save(chosenId: string | null = chosen) {
    const problem = validate();
    if (problem) {
      setMsg({ tone: "error", text: problem });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const r = await wsApi.saveMeeting(body(chosenId));
      try {
        localStorage.removeItem(LOCAL_KEY);
      } catch {
        /* ignore */
      }
      void reload();
      navigate(`/workspace/meetings/${r.meeting.id}?saved=1`, { replace: true });
    } catch (e) {
      const err = wsError(e);
      if (err.subscriptionRequired || err.status === 402) {
        if (err.draftId) setDraftId(err.draftId);
        setSubErr(err);
      } else if (err.code === "CONTACT_CONFLICT" && err.candidates?.length) setConflict(err);
      else if (err.code === "OFFLINE") setMsg({ tone: "info", text: "You appear to be offline. Your form is kept on this device — press Save again when you are back online." });
      else setMsg({ tone: "error", text: err.message });
      // A new key only when the server definitely did not save the record.
      if (err.status >= 400 && err.status < 500) setIdemKey(newKey());
    } finally {
      setBusy(false);
    }
  }

  async function saveDraft() {
    setBusy(true);
    try {
      const d = await wsApi.saveDraft({ id: draftId, kind: "meeting", data: f });
      setDraftId(d.id);
      setMsg({ tone: "ok", text: `Draft saved. It is kept until ${fmtDate(d.expiresAt)}.` });
    } catch (e) {
      const err = wsError(e);
      setMsg({ tone: err.code === "OFFLINE" ? "info" : "error", text: err.code === "OFFLINE" ? "You are offline. The draft is kept on this device and can be saved later." : err.message });
    } finally {
      setBusy(false);
    }
  }

  /* --------------------------------------------------- render */
  const list = (k: string) => (lists[k] ?? []).filter((x) => x.active !== false && !x.archived);
  const offsets = list("reminder_offsets");
  const contactBadge = f.contactId ? (
    <span className="wsx-newbadge wsx-newbadge--existing">
      <b>
        <CheckIcon /> Existing Contact
      </b>
      <span>(from My Contacts)</span>
    </span>
  ) : f.saveContact && (f.firstName || f.email) ? (
    <span className="wsx-newbadge">
      <b>
        <CheckIcon /> New Contact
      </b>
      <span>(will be saved to My Contacts)</span>
    </span>
  ) : null;

  return (
    <div className="wsx-meetpage">
      <div className="wsx-meet">
        <div>
          <div className="wsx-head" style={{ marginBottom: 8 }}>
            <span className="wsx-head__icon" aria-hidden="true">
              <CalendarCheck />
            </span>
            <div className="wsx-head__text">
              <h1>New Meeting Record</h1>
              <p>Record a meeting, manage the contact, send a thank you email, and schedule a follow-up if needed.</p>
            </div>
            <div className="wsx-head__actions">
              <div className="wsx-tabs" role="tablist" aria-label="Form detail" style={{ margin: 0 }}>
                <button type="button" role="tab" aria-selected={f.mode === "quick"} className={f.mode === "quick" ? "is-on" : ""} onClick={() => set("mode", "quick")}>
                  Quick
                </button>
                <button type="button" role="tab" aria-selected={f.mode === "detailed"} className={f.mode === "detailed" ? "is-on" : ""} onClick={() => set("mode", "detailed")}>
                  Detailed
                </button>
              </div>
            </div>
          </div>

          {restore && (
            <div className="wsx-toast wsx-toast--info" style={{ marginBottom: 10 }}>
              <span>An unsaved meeting form was found on this device.</span>
              <button
                type="button"
                className="wsx-btn wsx-btn--sm"
                onClick={() => {
                  setF({ ...blank(tz), ...restore });
                  setRestore(null);
                }}
              >
                Restore it
              </button>
              <button
                type="button"
                className="wsx-btn wsx-btn--sm wsx-btn--ghost"
                onClick={() => {
                  setRestore(null);
                  try {
                    localStorage.removeItem(LOCAL_KEY);
                  } catch {
                    /* ignore */
                  }
                }}
              >
                Discard
              </button>
            </div>
          )}
          {msg && (
            <div className={`wsx-toast wsx-toast--${msg.tone}`} style={{ marginBottom: 10 }} role={msg.tone === "error" ? "alert" : "status"}>
              <span>{msg.text}</span>
            </div>
          )}

          {/* 1. Contact */}
          <Section icon={UserRound} title="1. Contact Information" extra={contactBadge} className="wsx-sec--contact">
            <div className="wsx-contact">
              <div className="wsx-suggest">
                <Field label="First Name" required>
                  <input
                    className="wsx-input"
                    value={f.firstName}
                    autoComplete="off"
                    onChange={(e) => {
                      patch({ firstName: e.target.value, ...(f.contactId ? { contactId: null } : {}) });
                      setSuggOpen(true);
                    }}
                    onFocus={() => setSuggOpen(true)}
                    onBlur={() => window.setTimeout(() => setSuggOpen(false), 150)}
                    aria-autocomplete="list"
                  />
                </Field>
                {suggOpen && sugg.length > 0 && (
                  <div className="wsx-suggest__list" role="listbox" aria-label="Matching contacts">
                    {sugg.map((c) => (
                      <button type="button" key={c.id} role="option" aria-selected="false" onMouseDown={(e) => e.preventDefault()} onClick={() => void useContact(c)}>
                        <b>{c.fullName}</b>
                        <small>{[c.email, c.phone, c.organization].filter(Boolean).join(" · ")}</small>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <Field label="Last Name">
                <input className="wsx-input" value={f.lastName} onChange={(e) => set("lastName", e.target.value)} />
              </Field>
              <div className="wsx-contact__opts">
                <h3>Contact Options</h3>
                <Check label="Save to My Contacts" checked={f.saveContact || Boolean(f.contactId)} disabled={Boolean(f.contactId) || !can("contacts")} onChange={(v) => set("saveContact", v)} hint="New people are added to My Contacts automatically. An existing contact is never duplicated." />
                <Check label="Person agreed to receive emails" checked={f.agreedEmails} onChange={(v) => set("agreedEmails", v)} />
                <Check label="Allow meeting reminders" checked={f.allowReminders} onChange={(v) => set("allowReminders", v)} hint="Reminder emails are only sent to people who agreed to receive them." />
                <Check label="Allow future follow-up emails" checked={f.allowFollowUp} onChange={(v) => set("allowFollowUp", v)} />
              </div>
              <Field label="Email">
                <span className="wsx-iconinput">
                  <Mail aria-hidden="true" />
                  <input className="wsx-input" type="email" value={f.email} aria-invalid={Boolean(f.email) && !emailOk} onChange={(e) => set("email", e.target.value)} />
                </span>
              </Field>
              <Field label="Phone Number">
                <span className="wsx-iconinput">
                  <Phone aria-hidden="true" />
                  <input className="wsx-input" type="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} />
                </span>
              </Field>
              <Field label="Organization">
                <span className="wsx-iconinput">
                  <Building2 aria-hidden="true" />
                  <input className="wsx-input" value={f.organization} onChange={(e) => set("organization", e.target.value)} />
                </span>
              </Field>
              <Field label="Position / Title">
                <input className="wsx-input" value={f.title} onChange={(e) => set("title", e.target.value)} />
              </Field>
            </div>
            {lookup && !f.contactId && (
              <div className="wsx-toast wsx-toast--info" style={{ marginTop: 8 }}>
                <span>
                  <b>{lookup.fullName}</b> is already in My Contacts with this {lookup.email && lookup.email.toLowerCase() === f.email.trim().toLowerCase() ? "email" : "phone number"}.
                </span>
                <button type="button" className="wsx-btn wsx-btn--sm" onClick={() => void useContact(lookup)}>
                  Use existing contact
                </button>
              </div>
            )}
            {f.mode === "detailed" && (
              <div style={{ marginTop: 10 }}>
                <div className="wsx-grid wsx-grid--3">
                  <Field label="Preferred language">
                    <select className="wsx-select" value={f.language} onChange={(e) => set("language", e.target.value)}>
                      <option value="">Same as mine</option>
                      {list("languages").map((l) => (
                        <option key={l.key} value={l.key}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                {f.extra.map((x, i) => (
                  <div key={i} className="wsx-grid wsx-grid--4" style={{ marginTop: 8, alignItems: "end" }}>
                    <Field label={`Other person ${i + 1} — first name`}>
                      <input className="wsx-input" value={x.firstName} onChange={(e) => set("extra", f.extra.map((y, j) => (j === i ? { ...y, firstName: e.target.value } : y)))} />
                    </Field>
                    <Field label="Last name">
                      <input className="wsx-input" value={x.lastName} onChange={(e) => set("extra", f.extra.map((y, j) => (j === i ? { ...y, lastName: e.target.value } : y)))} />
                    </Field>
                    <Field label="Email">
                      <input className="wsx-input" type="email" value={x.email} onChange={(e) => set("extra", f.extra.map((y, j) => (j === i ? { ...y, email: e.target.value } : y)))} />
                    </Field>
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <Check label="Agreed to emails" checked={x.agreed} onChange={(v) => set("extra", f.extra.map((y, j) => (j === i ? { ...y, agreed: v } : y)))} />
                      <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" aria-label="Remove person" onClick={() => set("extra", f.extra.filter((_, j) => j !== i))}>
                        <Trash2 />
                      </button>
                    </div>
                  </div>
                ))}
                {f.extra.length < 9 && (
                  <button type="button" className="wsx-btn wsx-btn--sm" style={{ marginTop: 8 }} onClick={() => set("extra", [...f.extra, { firstName: "", lastName: "", email: "", agreed: false }])}>
                    <Plus /> Add another person
                  </button>
                )}
              </div>
            )}
          </Section>

          {/* 2. Meeting details */}
          <Section icon={CalendarDays} title="2. Meeting Details">
            <div className="wsx-detail-row">
              <CalendarDays aria-hidden="true" />
              <Field label="Date">
                <input className="wsx-input" type="date" value={f.date} onChange={(e) => set("date", e.target.value)} />
              </Field>
              <Clock aria-hidden="true" />
              <Field label="Time">
                <select className="wsx-select" value={f.time} onChange={(e) => set("time", e.target.value)}>
                  {!TIMES.includes(f.time) && <option value={f.time}>{timeLabel(f.time)}</option>}
                  {TIMES.map((t) => (
                    <option key={t} value={t}>
                      {timeLabel(t)}
                    </option>
                  ))}
                </select>
              </Field>
              <Hourglass aria-hidden="true" />
              <Field label="Duration">
                <select className="wsx-select" value={f.durationMin} onChange={(e) => set("durationMin", Number(e.target.value))}>
                  {DURATIONS.map((d) => (
                    <option key={d} value={d}>
                      {durLabel(d)}
                    </option>
                  ))}
                </select>
              </Field>
              <Video aria-hidden="true" />
              <Field label="Method">
                <select className="wsx-select" value={f.method} onChange={(e) => set("method", e.target.value)}>
                  {Object.entries(METHOD_LABEL).map(([k, v]) => (
                    <option key={k} value={k} disabled={k === "fockis_meeting" && !can("fockis_meeting", false)}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="wsx-grid wsx-reasonrow">
              <Field label="Reason for the Meeting">
                <select className="wsx-select" value={f.reason} onChange={(e) => set("reason", e.target.value)}>
                  <option value="">Select a reason</option>
                  {list("meeting_reasons").map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>
              <BarChart3 aria-hidden="true" style={{ width: 26, height: 26, color: "#1652c8", marginBottom: 4 }} />
              <Field label="Meeting Outcome">
                <select className="wsx-select" value={f.outcome} onChange={(e) => set("outcome", e.target.value)}>
                  <option value="">{future ? "Not applicable yet" : "Select the outcome"}</option>
                  {list("meeting_outcomes").map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>
              {f.method === "fockis_meeting" ? (
                <div className={"wsx-integrated" + (future && can("fockis_meeting") ? "" : " wsx-integrated--warn")}>
                  <h4>
                    <Video /> Fockis Meeting <em>(Integrated)</em>
                  </h4>
                  {future && can("fockis_meeting") ? (
                    <>
                      <p>
                        <CheckIcon /> Meeting link will be created automatically.
                      </p>
                      <p>
                        <CheckIcon /> Included in emails and reminders.
                      </p>
                      <Field label="Maximum participants" required hint={capacityHint(capacity)}>
                        <input
                          className="wsx-input"
                          type="number"
                          inputMode="numeric"
                          min={2}
                          step={1}
                          placeholder="e.g. 10"
                          value={f.maxParticipants ?? ""}
                          onChange={(e) => set("maxParticipants", e.target.value.replace(/[^\d]/g, "").slice(0, 5))}
                        />
                      </Field>
                    </>
                  ) : (
                    <p>
                      <AlertTriangle /> {future ? "Fockis Meeting is not available on your account." : "This meeting is in the past, so no new link is created."}
                    </p>
                  )}
                </div>
              ) : f.method === "in_person" ? (
                <Field label="Location">
                  <input className="wsx-input" value={f.location} onChange={(e) => set("location", e.target.value)} />
                </Field>
              ) : f.method === "phone" ? (
                <Field label="Phone instructions">
                  <input className="wsx-input" value={f.phoneInstructions} onChange={(e) => set("phoneInstructions", e.target.value)} />
                </Field>
              ) : f.method === "external_online" ? (
                <Field label="Meeting link (https://)">
                  <input className="wsx-input" type="url" value={f.externalLink} onChange={(e) => set("externalLink", e.target.value)} />
                </Field>
              ) : (
                <Field label="Details">
                  <input className="wsx-input" value={f.location} onChange={(e) => set("location", e.target.value)} />
                </Field>
              )}
            </div>
            {(f.reason === "other" || f.outcome === "other") && (
              <div className="wsx-grid wsx-grid--2" style={{ marginTop: 8 }}>
                {f.reason === "other" ? (
                  <Field label="Describe the reason" required>
                    <input className="wsx-input" value={f.reasonOther} onChange={(e) => set("reasonOther", e.target.value)} />
                  </Field>
                ) : (
                  <span />
                )}
                {f.outcome === "other" && (
                  <Field label="Describe the outcome">
                    <input className="wsx-input" value={f.outcomeOther} onChange={(e) => set("outcomeOther", e.target.value)} />
                  </Field>
                )}
              </div>
            )}
            <div className="wsx-zone">
              <Field label="Time zone" hint="Times above and in emails and reminders use this zone.">
                <select
                  className="wsx-select"
                  value={f.timezone}
                  onChange={(e) => {
                    zoneTouched.current = true;
                    set("timezone", e.target.value);
                  }}
                >
                  {zoneOptions(f.timezone, browserZone(), access?.me.timezone).map((z) => (
                    <option key={z.value} value={z.value}>
                      {z.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </Section>

          {/* 3. Actions + notes */}
          <div className="wsx-split">
            <Section icon={CheckSquare} title="3. Actions to Complete">
              <div className="wsx-actions-grid">
                {list("actions")
                  .filter((a, i) => f.mode === "detailed" || i < 6 || a.key === "other" || f.actions.includes(a.key))
                  .map((a) => (
                  <Check
                    key={a.key}
                    label={a.label}
                    checked={f.actions.includes(a.key)}
                    onChange={(v) => {
                      if (a.key === "no_action_required") set("actions", v ? ["no_action_required"] : []);
                      else set("actions", v ? [...f.actions.filter((k) => k !== "no_action_required"), a.key] : f.actions.filter((k) => k !== a.key));
                    }}
                  />
                ))}
              </div>
              {f.actions.includes("other") && <input className="wsx-input" style={{ marginTop: 6 }} placeholder="Describe the action" value={f.actionOther} onChange={(e) => set("actionOther", e.target.value)} />}
            </Section>
            <section className="wsx-sec">
              <header className="wsx-sec__head">
                <h2 style={{ fontSize: 16 }}>
                  Additional Notes <span style={{ fontWeight: 500 }}>(optional)</span>
                </h2>
              </header>
              <div className="wsx-sec__body">
                <textarea className="wsx-textarea" aria-label="Additional notes" style={{ minHeight: 80 }} value={f.notes} onChange={(e) => set("notes", e.target.value)} />
                <small style={{ color: "#55627f" }}>Private — notes are never included in emails.</small>
              </div>
            </section>
          </div>
          {f.mode === "detailed" && (
            <Section icon={FileText} title="Discussion Details">
              <div className="wsx-grid wsx-grid--3">
                <Field label="Agreements">
                  <textarea className="wsx-textarea" value={f.agreements} onChange={(e) => set("agreements", e.target.value)} />
                </Field>
                <Field label="Decisions">
                  <textarea className="wsx-textarea" value={f.decisions} onChange={(e) => set("decisions", e.target.value)} />
                </Field>
                <Field label="Observations">
                  <textarea className="wsx-textarea" value={f.observations} onChange={(e) => set("observations", e.target.value)} />
                </Field>
              </div>
            </Section>
          )}

          {/* 4. Next meeting */}
          <Section icon={CalendarPlus} title="4. Next Meeting (Follow-Up)">
            <div className="wsx-grid wsx-grid--2" style={{ alignItems: "start" }}>
              <fieldset style={{ border: 0, margin: 0, padding: "0 0 0 34px" }}>
                <legend style={{ fontWeight: 800, color: "#0c2461", paddingLeft: 34, marginLeft: -34 }}>Did the person agree to another meeting?</legend>
                <Radio name="fu" label="Yes, schedule another meeting" checked={f.followUp === "yes"} onChange={() => set("followUp", "yes")} />
                <Radio name="fu" label="No, save meeting notes only" checked={f.followUp === "no"} onChange={() => set("followUp", "no")} />
                <Radio name="fu" label="Waiting for confirmation" checked={f.followUp === "waiting"} onChange={() => set("followUp", "waiting")} />
                <Radio name="fu" label="Decide later" checked={f.followUp === "later"} onChange={() => set("followUp", "later")} />
              </fieldset>
              <div className="wsx-infobox">
                <Info aria-hidden="true" />
                <div>
                  {f.followUp === "yes" ? (
                    <>
                      <strong>A new meeting will be created.</strong>
                      {f.fuMethod === "fockis_meeting" ? "The Fockis Meeting link is created when you save and added to the confirmation email and reminders." : "It will appear in My Meetings and My Calendar with your reminders."}
                    </>
                  ) : f.followUp === "waiting" ? (
                    <>
                      <strong>Waiting for the person's answer.</strong>
                      Choose a day to be reminded to contact them again.
                    </>
                  ) : f.followUp === "later" ? (
                    <>
                      <strong>No new meeting yet.</strong>
                      The record is marked for follow-up so you can schedule it later from My Meetings.
                    </>
                  ) : (
                    <>
                      <strong>No new meeting will be created.</strong>
                      The meeting record, contact information and notes will be saved. You can schedule a follow-up later if needed.
                    </>
                  )}
                </div>
              </div>
            </div>
            {f.followUp === "yes" && (
              <div style={{ marginTop: 10 }}>
                <div className="wsx-grid wsx-grid--4">
                  <Field label="Date" required>
                    <input className="wsx-input" type="date" min={today()} value={f.fuDate} onChange={(e) => set("fuDate", e.target.value)} />
                  </Field>
                  <Field label="Time" required>
                    <select className="wsx-select" value={f.fuTime} onChange={(e) => set("fuTime", e.target.value)}>
                      {TIMES.map((t) => (
                        <option key={t} value={t}>
                          {timeLabel(t)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Duration">
                    <select className="wsx-select" value={f.fuDuration} onChange={(e) => set("fuDuration", Number(e.target.value))}>
                      {DURATIONS.map((d) => (
                        <option key={d} value={d}>
                          {durLabel(d)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Method">
                    <select className="wsx-select" value={f.fuMethod} onChange={(e) => set("fuMethod", e.target.value)}>
                      {Object.entries(METHOD_LABEL).map(([k, v]) => (
                        <option key={k} value={k} disabled={k === "fockis_meeting" && !can("fockis_meeting", false)}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <div className="wsx-grid wsx-grid--2" style={{ marginTop: 8 }}>
                  <Field label="Purpose">
                    <input className="wsx-input" value={f.fuPurpose} onChange={(e) => set("fuPurpose", e.target.value)} placeholder="Follow-up meeting" />
                  </Field>
                  {f.fuMethod === "fockis_meeting" && (
                    <Field label="Maximum participants" required hint={capacityHint(capacity)}>
                      <input
                        className="wsx-input"
                        type="number"
                        inputMode="numeric"
                        min={2}
                        step={1}
                        placeholder="e.g. 10"
                        value={f.fuMax ?? ""}
                        onChange={(e) => set("fuMax", e.target.value.replace(/[^\d]/g, "").slice(0, 5))}
                      />
                    </Field>
                  )}
                  {f.fuMethod !== "fockis_meeting" && (
                    <Field label={f.fuMethod === "in_person" ? "Location" : f.fuMethod === "external_online" ? "Meeting link (https://)" : "Details"}>
                      <input className="wsx-input" value={f.fuLocation} onChange={(e) => set("fuLocation", e.target.value)} />
                    </Field>
                  )}
                </div>
                <div className="wsx-grid wsx-grid--3" style={{ marginTop: 8 }}>
                  <div>
                    <b style={{ color: "#0c2461" }}>Confirmation</b>
                    <Check label="Send a meeting confirmation email" checked={f.fuConfirm} disabled={!f.agreedEmails || !can("confirmation_emails", false)} onChange={(v) => set("fuConfirm", v)} hint="Sent only to people who agreed to receive emails, with a calendar invitation." />
                  </div>
                  <div>
                    <b style={{ color: "#0c2461" }}>Remind me</b>
                    {offsets.slice(4).map((o) => (
                      <Check key={o.key} label={o.label} checked={f.fuRemMe.includes(Number(o.value))} disabled={!can("reminders", false)} onChange={(v) => set("fuRemMe", v ? [...f.fuRemMe, Number(o.value)] : f.fuRemMe.filter((x) => x !== Number(o.value)))} />
                    ))}
                  </div>
                  <div>
                    <b style={{ color: "#0c2461" }}>Remind the contact</b>
                    {!f.allowReminders && <small style={{ display: "block", color: "#55627f" }}>Needs "Allow meeting reminders".</small>}
                    {offsets.slice(4).map((o) => (
                      <Check key={o.key} label={o.label} checked={f.fuRemContact.includes(Number(o.value))} disabled={!f.allowReminders || !can("reminders", false)} onChange={(v) => set("fuRemContact", v ? [...f.fuRemContact, Number(o.value)] : f.fuRemContact.filter((x) => x !== Number(o.value)))} />
                    ))}
                  </div>
                </div>
              </div>
            )}
            {f.followUp === "waiting" && (
              <div className="wsx-grid wsx-grid--3" style={{ marginTop: 10 }}>
                <Field label="Remind me to contact them on">
                  <input className="wsx-input" type="date" min={today()} value={f.contactLater} onChange={(e) => set("contactLater", e.target.value)} />
                </Field>
              </div>
            )}
          </Section>

          {/* 5. Thank you */}
          <Section
            icon={Mail}
            title="5. Thank You Email"
            extra={
              thankYouOn && tpl ? (
                <button type="button" className="wsx-btn wsx-btn--sm" onClick={() => setPreviewOpen(true)}>
                  <Eye /> Preview Template
                </button>
              ) : null
            }
          >
            {!can("thank_you_emails", false) ? (
              <p style={{ margin: 0, color: "#55627f" }}>{access?.features.thank_you_emails?.message || "Thank you emails are not available on your account."}</p>
            ) : (
              <>
                <Toggle label="Send a thank you email to the contact" checked={f.tySend} onChange={(v) => set("tySend", v)} />
                <Hint text="The email is sent from Fockis with your name, and replies go to your email address." />
                {f.tySend && (
                  <div className="wsx-grid wsx-tyrow">
                    <Field label="Email Template">
                      <select className="wsx-select" value={f.tyTemplateId} onChange={(e) => set("tyTemplateId", e.target.value)}>
                        {templates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                            {t.system ? "" : t.isDefault ? " (my default)" : " (mine)"}
                          </option>
                        ))}
                      </select>
                      <small>
                        <Link to="/workspace/settings/email-templates">Edit my templates</Link>
                      </small>
                    </Field>
                    <Field label="When to Send">
                      <select className="wsx-select" value={f.tyWhen} onChange={(e) => set("tyWhen", e.target.value)}>
                        {WHEN.map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                      {f.tyWhen === "custom" && <input className="wsx-input" style={{ marginTop: 6 }} type="datetime-local" value={f.tyCustomAt} onChange={(e) => set("tyCustomAt", e.target.value)} />}
                    </Field>
                    <div className="wsx-contact__opts" style={{ gridColumn: "auto", gridRow: "auto" }}>
                      <h3>Email Options (automatic)</h3>
                      <Check label="Include my name and signature" checked={f.tySignature} onChange={(v) => set("tySignature", v)} />
                      <Check label="Use contact's preferred language" checked={f.tyLang} onChange={(v) => set("tyLang", v)} hint="A template in the person's language is used when one exists." />
                      <Check label="Combine with meeting confirmation (if scheduled)" checked={f.tyCombine} onChange={(v) => set("tyCombine", v)} />
                      <Check label="Send a copy to me" checked={f.tyCopyMe} onChange={(v) => set("tyCopyMe", v)} />
                    </div>
                  </div>
                )}
              </>
            )}
          </Section>

          <div className="wsx-bottom wsx-sticky-save">
            <button type="button" className="wsx-btn wsx-btn--big" disabled={busy} onClick={() => void saveDraft()}>
              <Save /> Save Draft
            </button>
            <button type="button" className="wsx-btn wsx-btn--big wsx-btn--primary" disabled={busy} onClick={() => void save()}>
              <CheckIcon />
              <span className="wsx-btn__stack">
                {busy ? "Saving…" : "Save Meeting Record"}
                <small>(Save Contact, Send Thank You Email, and Manage Follow-Up)</small>
              </span>
            </button>
          </div>
        </div>

        {/* right column */}
        <aside className="wsx-meet__aside" aria-label="What will happen">
          <div className="wsx-auto">
            <span className="wsx-auto__ok" aria-hidden="true">
              <CheckIcon />
            </span>
            <div>
              <h3>Automatic Workflow</h3>
              <ul>
                {workflow.map((w) => (
                  <li key={w.text} className={w.on ? "" : "is-off"}>
                    <CheckIcon aria-hidden="true" />
                    {w.text}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <Section icon={FileText} title="Meeting Summary" className="wsx-summary">
            <dl>
              <dt>
                <Users />
              </dt>
              <dd className="k">Contact:</dd>
              <dd>
                {fullName || "—"} {!f.contactId && fullName && f.saveContact && <span className="wsx-badge wsx-badge--blue">New Contact</span>}
              </dd>
              <dt>
                <CalendarDays />
              </dt>
              <dd className="k">Meeting:</dd>
              <dd>{startsIso ? `${fmtDate(startsIso)} at ${fmtTime(startsIso)}` : "—"}</dd>
              <dt>
                <Video />
              </dt>
              <dd className="k">Method:</dd>
              <dd>{METHOD_LABEL[f.method]}</dd>
              <dt>
                <MessagesSquare />
              </dt>
              <dd className="k">Reason:</dd>
              <dd>{reasonLabel || "—"}</dd>
              <dt>
                <MailCheck />
              </dt>
              <dd className="k">Outcome:</dd>
              <dd>{outcomeLabel ? <span className="wsx-pill">{outcomeLabel}</span> : "—"}</dd>
              <dt>
                <Target />
              </dt>
              <dd className="k">Next Meeting:</dd>
              <dd>{f.followUp === "yes" ? (fuIso ? `${fmtDate(fuIso)} at ${fmtTime(fuIso)}` : "Choose a date") : f.followUp === "waiting" ? "Waiting for confirmation" : f.followUp === "later" ? "Decide later" : "Not scheduled"}</dd>
              <dt>
                <Mail />
              </dt>
              <dd className="k">Thank You Email:</dd>
              <dd>{thankYouOn ? `Yes – ${whenLabel}` : "No"}</dd>
            </dl>
          </Section>

          {thankYouOn && (
            <Section icon={Mail} title="Email Preview – Thank You">
              {preview ? (
                <EmailPreview subject={preview.subject} html={preview.html} join={preview.joinButton ? "" : null} note={preview.missing.length ? `Not filled yet: ${preview.missing.join(", ")}` : undefined} />
              ) : (
                <p style={{ margin: 0, color: "#55627f" }}>{tpl ? "Preparing preview…" : "Choose a template to see the email."}</p>
              )}
            </Section>
          )}
        </aside>
      </div>

      {previewOpen && preview && (
        <Modal title="Thank You Email Preview" onClose={() => setPreviewOpen(false)}>
          <EmailPreview subject={preview.subject} html={preview.html} join={preview.joinButton ? "" : null} />
          <p style={{ color: "#55627f", fontSize: 13 }}>Preview only — nothing is sent until you save the meeting record.</p>
        </Modal>
      )}
      {subErr && <SubscriptionDialog error={subErr} returnTo="/workspace/meetings/new" onClose={() => setSubErr(null)} />}
      {conflict && (
        <ConflictDialog
          message={conflict.message}
          candidates={conflict.candidates ?? []}
          onClose={() => setConflict(null)}
          onPick={(id) => {
            setConflict(null);
            setChosen(id);
            void save(id);
          }}
        />
      )}
      <span className="wsx-sr" aria-live="polite">
        {busy ? "Saving" : ""}
      </span>
    </div>
  );
}

/** Capacity check shared by both online-meeting fields (same rules as the server). */
function capacityProblem(raw: string | undefined, policy: { max: number | null; source: string | null } | null): string | null {
  const v = String(raw ?? "").trim();
  if (!v) return "Enter the maximum number of participants for the Fockis Meeting.";
  if (!/^\d+$/.test(v)) return "Maximum participants must be a whole number.";
  const n = Number(v);
  if (n < 2) return "A meeting needs at least 2 participants (you and one other person).";
  if (policy?.max != null && n > policy.max)
    return policy.source === "plan"
      ? `Your current subscription allows up to ${policy.max} participants per meeting. Please select a smaller capacity or upgrade your plan.`
      : `Fockis Meeting currently allows up to ${policy.max} participants per meeting. Please select a smaller capacity.`;
  return null;
}

function capacityHint(policy: { max: number | null } | null): string {
  return policy?.max != null ? `You are counted as one of them. Your plan allows up to ${policy.max}.` : "You are counted as one of them.";
}
