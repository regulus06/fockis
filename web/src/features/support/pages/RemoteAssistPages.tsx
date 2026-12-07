import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, CircleAlert, CircleCheck, KeyRound, LaptopMinimal, LoaderCircle, LogIn, Monitor, Pencil, Plus, ShieldAlert, ShieldCheck, Trash2, X } from "lucide-react";

import { useFockisTranslation } from "../../../i18n/useFockisTranslation";
import HelpShell from "../components/HelpShell";
import { useHelpQuery } from "../hooks/useHelpQuery";
import { useHelpToast } from "../hooks/useHelpToast";
import { useHelpUser } from "../hooks/useHelpUser";
import { apiError, remoteApi, type AccessGroup, type AccessRequest, type RemoteDevice } from "../remote/remoteApi";
import { REMOTE_LOCALES, remoteText, type RT, type RemoteText } from "../remote/remoteI18n";
import { ssApi } from "../../services-support/ssApi";
import "../styles/RemoteAssist.scss";

/* ---------------------------------------------------------------- helpers */

function useRT() {
  const { language } = useFockisTranslation();
  return { t: useMemo(() => remoteText(language), [language]), locale: REMOTE_LOCALES[language] };
}

const fmt = (v: string | null | undefined, locale: string, time = false) => {
  if (!v) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(locale, time ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" });
};

function PageHead({ t, title, sub, icon, actions }: { t: RT; title: string; sub: string; icon: ReactNode; actions?: ReactNode }) {
  return (
    <header className="fk-ra-head">
      <Link to="/help" className="fk-ra-back">
        <ArrowLeft size={16} aria-hidden="true" /> {t("backHelp")}
      </Link>
      <div className="fk-ra-head__row">
        <span className="fk-ra-head__icon" aria-hidden="true">
          {icon}
        </span>
        <div className="fk-ra-head__text">
          <h1>{title}</h1>
          <p>{sub}</p>
        </div>
        {actions ? <div className="fk-ra-head__actions">{actions}</div> : null}
      </div>
    </header>
  );
}

function SignedIn({ t, children }: { t: RT; children: ReactNode }) {
  const { user, status } = useHelpUser();
  if (status === "loading")
    return (
      <div className="fk-ra-panel fk-ra-state" role="status">
        <LoaderCircle className="fk-ra-spin" size={24} aria-hidden="true" />
      </div>
    );
  if (!user)
    return (
      <div className="fk-ra-panel fk-ra-state">
        <LogIn size={26} aria-hidden="true" />
        <p>{t("signInPage")}</p>
        <Link to={`/login?returnTo=${encodeURIComponent(window.location.pathname)}`} className="fk-ra-btn fk-ra-btn--primary">
          {t("signIn")}
        </Link>
      </div>
    );
  return <>{children}</>;
}

function Problem({ t, onRetry }: { t: RT; onRetry: () => void }) {
  return (
    <div className="fk-ra-panel fk-ra-state" role="alert">
      <CircleAlert size={26} aria-hidden="true" />
      <p>{t("loadError")}</p>
      <button type="button" className="fk-ra-btn fk-ra-btn--outline" onClick={onRetry}>
        {t("retry")}
      </button>
    </div>
  );
}

function Dialog({ title, onClose, children, closeLabel }: { title: string; onClose: () => void; children: ReactNode; closeLabel: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fk-ra-dialog" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fk-ra-dialog__box" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <div className="fk-ra-dialog__head">
          <h2>{title}</h2>
          <button type="button" className="fk-ra-icon-btn" onClick={onClose} aria-label={closeLabel}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const DEVICE_TYPES = ["desktop", "laptop", "tablet", "phone"] as const;
const OS = [
  ["windows", "Windows"],
  ["macos", "macOS"],
  ["linux", "Linux"],
  ["chromeos", "ChromeOS"],
  ["android", "Android"],
  ["ios", "iPhone (iOS)"],
  ["ipados", "iPad (iPadOS)"],
  ["other", "—"],
] as const;

/* ============================================================ My Devices */

function DeviceForm({ t, initial, onSave, onCancel, busy }: { t: RT; initial?: RemoteDevice; onSave: (b: { name: string; type: string; os: string; osVersion: string }) => void; onCancel: () => void; busy: boolean }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [type, setType] = useState(initial?.type ?? "laptop");
  const [os, setOs] = useState(initial?.os ?? "windows");
  const [osVersion, setOsVersion] = useState(initial?.osVersion ?? "");
  const renaming = Boolean(initial);
  return (
    <form
      className="fk-ra-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim().length >= 2) onSave({ name: name.trim(), type, os, osVersion: osVersion.trim() });
      }}
    >
      <label>
        <span>{t("devName")}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("devNamePh")} maxLength={60} required autoFocus />
      </label>
      {!renaming && (
        <div className="fk-ra-form__row">
          <label>
            <span>{t("devType")}</span>
            <select value={type} onChange={(e) => setType(e.target.value)}>
              {DEVICE_TYPES.map((v) => (
                <option key={v} value={v}>
                  {t(`type_${v}` as keyof RemoteText)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{t("devOs")}</span>
            <select value={os} onChange={(e) => setOs(e.target.value)}>
              {OS.map(([v, l]) => (
                <option key={v} value={v}>
                  {v === "other" ? t("os_other") : l}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{t("devOsVersion")}</span>
            <input value={osVersion} onChange={(e) => setOsVersion(e.target.value)} maxLength={40} />
          </label>
        </div>
      )}
      {!renaming && <p className="fk-ra-muted">{t("devPrivacy")}</p>}
      <div className="fk-ra-actions">
        <button type="button" className="fk-ra-btn fk-ra-btn--outline" onClick={onCancel}>
          {t("cancel")}
        </button>
        <button type="submit" className="fk-ra-btn fk-ra-btn--primary" disabled={busy || name.trim().length < 2}>
          {t("save")}
        </button>
      </div>
    </form>
  );
}

function DevicesContent({ t, locale }: { t: RT; locale: string }) {
  const notify = useHelpToast();
  const q = useHelpQuery(() => remoteApi.devices(), []);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<RemoteDevice | null>(null);
  const [removing, setRemoving] = useState<RemoteDevice | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<{ items: RemoteDevice[]; max: number }>, after: () => void) {
    setBusy(true);
    try {
      q.setData(await fn());
      after();
      notify(t("done"));
    } catch (e) {
      notify(apiError(e, t("failed")), "error");
    } finally {
      setBusy(false);
    }
  }

  if (q.loading && !q.data)
    return (
      <div className="fk-ra-panel fk-ra-state" role="status">
        <LoaderCircle className="fk-ra-spin" size={24} aria-hidden="true" />
      </div>
    );
  if (q.error && !q.data) return <Problem t={t} onRetry={() => void q.refetch()} />;
  const d = q.data!;
  const full = d.items.length >= d.max;

  return (
    <>
      <div className="fk-ra-toolbar">
        <button type="button" className="fk-ra-btn fk-ra-btn--primary" onClick={() => setAdding(true)} disabled={full}>
          <Plus size={18} aria-hidden="true" /> {t("devRegister")}
        </button>
        {full && <span className="fk-ra-muted">{t("devMax", { n: d.max })}</span>}
      </div>

      {!d.items.length ? (
        <div className="fk-ra-panel fk-ra-state">
          <LaptopMinimal size={30} aria-hidden="true" />
          <h2>{t("devEmpty")}</h2>
          <p>{t("devEmptyText")}</p>
        </div>
      ) : (
        <ul className="fk-ra-devices">
          {d.items.map((x) => (
            <li key={x.id} className="fk-ra-panel fk-ra-device">
              <div className="fk-ra-device__head">
                <span className="fk-ra-device__icon" aria-hidden="true">
                  <Monitor size={24} />
                </span>
                <div>
                  <h2>{x.name}</h2>
                  <p>
                    {t(`type_${x.type}` as keyof RemoteText)} · {x.osLabel}
                    {x.osVersion ? ` ${x.osVersion}` : ""}
                  </p>
                </div>
              </div>
              <dl className="fk-ra-facts">
                <div>
                  <dt>{t("devApp")}</dt>
                  <dd>{x.appVersion || t("notInstalled")}</dd>
                </div>
                <div>
                  <dt>{t("devRegistered")}</dt>
                  <dd>{fmt(x.registeredAt, locale)}</dd>
                </div>
                <div>
                  <dt>{t("devLastConn")}</dt>
                  <dd>{x.lastConnectedAt ? fmt(x.lastConnectedAt, locale, true) : t("never")}</dd>
                </div>
                <div>
                  <dt>{t("devConnection")}</dt>
                  <dd className="fk-ra-dim">{t(`conn_${x.connection}` as keyof RemoteText)}</dd>
                </div>
                <div>
                  <dt>{t("devSession")}</dt>
                  <dd className={x.activeSession ? "fk-ra-live" : undefined}>{x.activeSession ? t("activeSession") : t("noActive")}</dd>
                </div>
              </dl>
              <div className="fk-ra-actions fk-ra-actions--wrap">
                <Link to={`/help/remote-assist?device=${x.id}`} className="fk-ra-btn fk-ra-btn--primary">
                  {t("devRequest")}
                </Link>
                <Link to="/help/access-requests" className="fk-ra-btn fk-ra-btn--outline">
                  {t("devHistory")}
                </Link>
                <button type="button" className="fk-ra-btn fk-ra-btn--ghost" onClick={() => setEditing(x)}>
                  <Pencil size={16} aria-hidden="true" /> {t("devRename")}
                </button>
                <button type="button" className="fk-ra-btn fk-ra-btn--danger" onClick={() => setRemoving(x)}>
                  <Trash2 size={16} aria-hidden="true" /> {t("devRemove")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {adding && (
        <Dialog title={t("devRegister")} onClose={() => setAdding(false)} closeLabel={t("close")}>
          <DeviceForm t={t} busy={busy} onCancel={() => setAdding(false)} onSave={(b) => void run(() => remoteApi.register(b), () => setAdding(false))} />
        </Dialog>
      )}
      {editing && (
        <Dialog title={t("devRename")} onClose={() => setEditing(null)} closeLabel={t("close")}>
          <DeviceForm t={t} busy={busy} initial={editing} onCancel={() => setEditing(null)} onSave={(b) => void run(() => remoteApi.rename(editing.id, b.name), () => setEditing(null))} />
        </Dialog>
      )}
      {removing && (
        <Dialog title={t("devRemove")} onClose={() => setRemoving(null)} closeLabel={t("close")}>
          <p className="fk-ra-dialog__text">{t("removeConfirm", { name: removing.name })}</p>
          <div className="fk-ra-actions">
            <button type="button" className="fk-ra-btn fk-ra-btn--outline" onClick={() => setRemoving(null)}>
              {t("cancel")}
            </button>
            <button type="button" className="fk-ra-btn fk-ra-btn--danger-solid" disabled={busy} onClick={() => void run(() => remoteApi.remove(removing.id), () => setRemoving(null))}>
              {t("removeYes")}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

/** /help/devices */
export function MyDevicesPage() {
  const { t, locale } = useRT();
  return (
    <HelpShell>
      <div className="fk-ra-page">
        <PageHead t={t} title={t("devTitle")} sub={t("devSub")} icon={<Monitor size={26} />} />
        <SignedIn t={t}>
          <DevicesContent t={t} locale={locale} />
        </SignedIn>
      </div>
    </HelpShell>
  );
}

/* ======================================================= Access Requests */

const GROUPS: AccessGroup[] = ["pending", "approved", "active", "completed", "declined", "expired", "revoked"];

function AccessCard({ r, t, locale, onAct }: { r: AccessRequest; t: RT; locale: string; onAct: (r: AccessRequest, kind: "approve" | "info" | "report" | "decline" | "revoke") => void }) {
  const label = (p: string) => {
    const key = `perm_${p}` as keyof RemoteText;
    return t(key) === key ? p : t(key);
  };
  const status = r.status === "info_requested" ? t("status_info_requested") : r.status === "reported" ? t("status_reported") : t(`tab_${r.group}` as keyof RemoteText);
  return (
    <li className="fk-ra-panel fk-ra-req">
      <div className="fk-ra-req__head">
        <div>
          <span className="fk-ra-ref">{r.reference}</span>
          <h2>{r.technician.name}</h2>
          <p className="fk-ra-muted">
            {t("technician")} · {r.technician.role}
          </p>
        </div>
        <span className={`fk-ra-status fk-ra-status--${r.group}`}>{status}</span>
      </div>
      <p className={r.technician.verified ? "fk-ra-verified" : "fk-ra-unverified"}>
        {r.technician.verified ? <ShieldCheck size={16} aria-hidden="true" /> : <ShieldAlert size={16} aria-hidden="true" />} {r.technician.verified ? t("verified") : t("notVerified")}
      </p>
      <dl className="fk-ra-facts">
        <div>
          <dt>{t("supportRequest")}</dt>
          <dd>
            <Link to={`/support/my-requests/${r.caseId}`}>{r.caseReference}</Link>
          </dd>
        </div>
        <div>
          <dt>{t("device")}</dt>
          <dd>{r.device ? `${r.device.name} · ${r.device.osLabel}${r.device.removed ? ` (${t("deviceRemoved")})` : ""}` : "—"}</dd>
        </div>
        <div>
          <dt>{t("duration")}</dt>
          <dd>{t("minutes", { n: r.durationMinutes })}</dd>
        </div>
        <div>
          <dt>{t("expires")}</dt>
          <dd>{fmt(r.expiresAt, locale, true)}</dd>
        </div>
        {r.agreementVersion && (
          <div>
            <dt>{t("agreement")}</dt>
            <dd>{r.agreementVersion}</dd>
          </div>
        )}
      </dl>
      <p className="fk-ra-reason">
        <strong>{t("reason")}:</strong> {r.reason}
      </p>
      <div className="fk-ra-perms">
        <strong>{r.group === "pending" ? t("permissionsAsked") : t("approvedPerms")}</strong>
        <ul>
          {(r.group === "pending" ? r.permissions.map((p) => p.value) : r.approvedPermissions).map((p) => (
            <li key={p}>
              <KeyRound size={14} aria-hidden="true" /> {label(p)}
            </li>
          ))}
        </ul>
      </div>
      {r.group === "pending" && (
        <div className="fk-ra-actions fk-ra-actions--wrap">
          <button type="button" className="fk-ra-btn fk-ra-btn--primary" onClick={() => onAct(r, "approve")} disabled={!r.technician.verified || !r.device || r.device.removed}>
            {t("approve")}
          </button>
          <button type="button" className="fk-ra-btn fk-ra-btn--outline" onClick={() => onAct(r, "decline")}>
            {t("decline")}
          </button>
          <button type="button" className="fk-ra-btn fk-ra-btn--ghost" onClick={() => onAct(r, "info")}>
            {t("moreInfo")}
          </button>
          <button type="button" className="fk-ra-btn fk-ra-btn--danger" onClick={() => onAct(r, "report")}>
            {t("report")}
          </button>
        </div>
      )}
      {(r.group === "approved" || r.group === "active") && (
        <>
          <p className="fk-ra-muted">{t("noConnectionYet")}</p>
          <div className="fk-ra-actions">
            <button type="button" className="fk-ra-btn fk-ra-btn--danger-solid" onClick={() => onAct(r, "revoke")}>
              {t("revoke")}
            </button>
          </div>
        </>
      )}
    </li>
  );
}

function AccessContent({ t, locale }: { t: RT; locale: string }) {
  const notify = useHelpToast();
  const q = useHelpQuery(() => remoteApi.access(), []);
  const [tab, setTab] = useState<AccessGroup>("pending");
  const [dialog, setDialog] = useState<{ r: AccessRequest; kind: "approve" | "info" | "report" | "decline" | "revoke" } | null>(null);
  const [perms, setPerms] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  function open(r: AccessRequest, kind: "approve" | "info" | "report" | "decline" | "revoke") {
    // Least privilege: only screen viewing is ticked to start with.
    setPerms(kind === "approve" ? ["screen_view"] : []);
    setMessage("");
    setDialog({ r, kind });
  }

  async function submit() {
    if (!dialog) return;
    const action = { approve: "approve", info: "request_info", report: "report", decline: "decline", revoke: "revoke" }[dialog.kind] as "approve" | "request_info" | "report" | "decline" | "revoke";
    setBusy(true);
    try {
      q.setData(await remoteApi.decide(dialog.r.id, action, { permissions: perms, message }));
      setDialog(null);
      notify(t("done"));
    } catch (e) {
      notify(apiError(e, t("failed")), "error");
    } finally {
      setBusy(false);
    }
  }

  if (q.loading && !q.data)
    return (
      <div className="fk-ra-panel fk-ra-state" role="status">
        <LoaderCircle className="fk-ra-spin" size={24} aria-hidden="true" />
      </div>
    );
  if (q.error && !q.data) return <Problem t={t} onRetry={() => void q.refetch()} />;
  const d = q.data!;
  const list = d.items.filter((i) => i.group === tab);
  const label = (p: string) => {
    const key = `perm_${p}` as keyof RemoteText;
    return t(key) === key ? p : t(key);
  };

  return (
    <>
      <div className="fk-ra-tabs" role="tablist" aria-label={t("accTitle")}>
        {GROUPS.map((g) => (
          <button key={g} type="button" role="tab" aria-selected={tab === g} className={tab === g ? "is-on" : ""} onClick={() => setTab(g)}>
            {t(`tab_${g}` as keyof RemoteText)}
            <span>{d.counts[g] ?? 0}</span>
          </button>
        ))}
      </div>

      {!d.items.length ? (
        <div className="fk-ra-panel fk-ra-state">
          <ShieldCheck size={30} aria-hidden="true" />
          <p>{t("accEmptyAll")}</p>
        </div>
      ) : !list.length ? (
        <div className="fk-ra-panel fk-ra-state">
          <p>{t("accEmpty")}</p>
        </div>
      ) : (
        <ul className="fk-ra-reqs">
          {list.map((r) => (
            <AccessCard key={r.id} r={r} t={t} locale={locale} onAct={open} />
          ))}
        </ul>
      )}

      {dialog && (
        <Dialog
          title={{ approve: t("approveTitle"), info: t("infoTitle"), report: t("reportTitle"), decline: t("decline"), revoke: t("revoke") }[dialog.kind]}
          onClose={() => setDialog(null)}
          closeLabel={t("close")}
        >
          {dialog.kind === "approve" && (
            <>
              <p className="fk-ra-dialog__text">{t("approveText")}</p>
              <ul className="fk-ra-checks">
                {dialog.r.permissions.map((p) => {
                  const required = p.value === "screen_view";
                  return (
                    <li key={p.value}>
                      <label>
                        <input
                          type="checkbox"
                          checked={perms.includes(p.value)}
                          disabled={required}
                          onChange={(e) => setPerms((cur) => (e.target.checked ? [...cur, p.value] : cur.filter((x) => x !== p.value)))}
                        />
                        <span>{label(p.value)}</span>
                        {required && <em>{t("requiredTag")}</em>}
                      </label>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {dialog.kind === "info" && <textarea className="fk-ra-textarea" rows={4} maxLength={1000} placeholder={t("infoPh")} value={message} onChange={(e) => setMessage(e.target.value)} />}
          {dialog.kind === "report" && (
            <>
              <p className="fk-ra-dialog__text">{t("reportText")}</p>
              <textarea className="fk-ra-textarea" rows={3} maxLength={1000} placeholder={t("reportPh")} value={message} onChange={(e) => setMessage(e.target.value)} />
            </>
          )}
          {(dialog.kind === "decline" || dialog.kind === "revoke") && <p className="fk-ra-dialog__text">{dialog.kind === "decline" ? t("declineConfirm") : t("noConnectionYet")}</p>}
          <div className="fk-ra-actions">
            <button type="button" className="fk-ra-btn fk-ra-btn--outline" onClick={() => setDialog(null)}>
              {t("cancel")}
            </button>
            <button
              type="button"
              className={`fk-ra-btn ${dialog.kind === "approve" || dialog.kind === "info" ? "fk-ra-btn--primary" : "fk-ra-btn--danger-solid"}`}
              disabled={busy || (dialog.kind === "info" && message.trim().length < 5)}
              onClick={() => void submit()}
            >
              {{ approve: t("confirmApprove"), info: t("send"), report: t("confirmReport"), decline: t("decline"), revoke: t("revoke") }[dialog.kind]}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

/** /help/access-requests */
export function AccessRequestsPage() {
  const { t, locale } = useRT();
  return (
    <HelpShell>
      <div className="fk-ra-page">
        <PageHead t={t} title={t("accTitle")} sub={t("accSub")} icon={<ShieldCheck size={26} />} />
        <SignedIn t={t}>
          <AccessContent t={t} locale={locale} />
        </SignedIn>
      </div>
    </HelpShell>
  );
}

/* ============================================ Request Remote Assistance */

const ASSIST = ["screen_sharing", "remote_troubleshooting", "computer_security", "software_configuration", "network_troubleshooting", "other"] as const;
const CONSENTS = ["accuracy", "processing", "contact", "terms"] as const;

function RequestContent({ t }: { t: RT }) {
  const [params] = useSearchParams();
  const info = useHelpQuery(() => remoteApi.info(), []);
  const devices = useHelpQuery(() => remoteApi.devices(), []);
  const prefill = useHelpQuery(() => ssApi.prefill(), []);
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    accountType: "individual",
    title: "",
    description: "",
    urgency: "normal",
    preferredDate: "",
    preferredTime: "",
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
    communication: "email",
    deviceId: params.get("device") ?? "",
    deviceName: "",
    deviceType: "laptop",
    os: "windows",
  });
  const [assist, setAssist] = useState<string[]>([]);
  const [consents, setConsents] = useState<Record<string, boolean>>({});
  const [ack, setAck] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    const p = prefill.data;
    if (p) setForm((f) => ({ ...f, firstName: f.firstName || p.firstName || "", lastName: f.lastName || p.lastName || "", email: f.email || p.email || "", phone: f.phone || p.phone || "" }));
  }, [prefill.data]);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const myDevices = devices.data?.items ?? [];
  const useOwn = Boolean(form.deviceId) && myDevices.some((d) => d.id === form.deviceId);

  if (info.loading && !info.data)
    return (
      <div className="fk-ra-panel fk-ra-state" role="status">
        <LoaderCircle className="fk-ra-spin" size={24} aria-hidden="true" />
      </div>
    );
  if (info.error && !info.data) return <Problem t={t} onRetry={() => void info.refetch()} />;
  const elig = info.data!.eligibility;
  if (!elig.eligible)
    return (
      <div className="fk-ra-panel fk-ra-state">
        <ShieldAlert size={28} aria-hidden="true" />
        <p>{elig.reason === "date_of_birth_needed" ? t("raDob") : t("raAdults")}</p>
        {elig.reason === "date_of_birth_needed" && (
          <Link to="/settings/age-assurance" className="fk-ra-btn fk-ra-btn--primary">
            {t("raAddDob")}
          </Link>
        )}
      </div>
    );

  if (done)
    return (
      <div className="fk-ra-panel fk-ra-state" role="status">
        <CircleCheck size={34} className="fk-ra-ok" aria-hidden="true" />
        <h2>{t("sentTitle")}</h2>
        <p>{t("sentText", { ref: done })}</p>
        <Link to="/support/my-requests" className="fk-ra-btn fk-ra-btn--primary">
          {t("viewRequests")}
        </Link>
      </div>
    );

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!assist.length) return setError(t("chooseHelp"));
    if (!useOwn && form.deviceName.trim().length < 2) return setError(t("needDeviceName"));
    if (form.description.trim().length < 10) return setError(t("descShort"));
    if (!CONSENTS.every((k) => consents[k])) return setError(t("needConsents"));
    if (!ack) return setError(t("needAck"));
    setBusy(true);
    try {
      const res = await ssApi.submit(
        "service_request",
        {
          ...form,
          deviceId: useOwn ? form.deviceId : "",
          customerType: form.accountType,
          remoteAssist: true,
          assistTypes: assist,
          authorizationAck: true,
          consents,
          source: "fockis_app",
        },
        files,
      );
      setDone(res.reference);
    } catch (err) {
      setError(apiError(err, t("failed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="fk-ra-panel fk-ra-form fk-ra-request" onSubmit={submit} noValidate>
      <fieldset>
        <legend>{t("yourInfo")}</legend>
        <div className="fk-ra-form__row">
          <label>
            <span>{t("firstName")}</span>
            <input value={form.firstName} onChange={set("firstName")} autoComplete="given-name" required />
          </label>
          <label>
            <span>{t("lastName")}</span>
            <input value={form.lastName} onChange={set("lastName")} autoComplete="family-name" required />
          </label>
        </div>
        <div className="fk-ra-form__row">
          <label>
            <span>{t("email")}</span>
            <input type="email" value={form.email} onChange={set("email")} autoComplete="email" required />
          </label>
          <label>
            <span>{t("phone")}</span>
            <input type="tel" value={form.phone} onChange={set("phone")} autoComplete="tel" />
          </label>
          <label>
            <span>{t("accountType")}</span>
            <select value={form.accountType} onChange={set("accountType")}>
              {(["individual", "business", "organization"] as const).map((v) => (
                <option key={v} value={v}>
                  {t(`acc_${v}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>{t("helpType")}</legend>
        <div className="fk-ra-choices">
          {ASSIST.map((v) => (
            <label key={v} className={assist.includes(v) ? "is-on" : ""}>
              <input type="checkbox" checked={assist.includes(v)} onChange={(e) => setAssist((cur) => (e.target.checked ? [...cur, v] : cur.filter((x) => x !== v)))} />
              <span>{t(`assist_${v}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>{t("deviceSection")}</legend>
        {myDevices.length > 0 && (
          <label>
            <span>{t("useRegistered")}</span>
            <select value={useOwn ? form.deviceId : ""} onChange={set("deviceId")}>
              <option value="">{t("otherDevice")}</option>
              {myDevices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} · {d.osLabel}
                </option>
              ))}
            </select>
          </label>
        )}
        {!useOwn && (
          <div className="fk-ra-form__row">
            <label>
              <span>{t("devName")}</span>
              <input value={form.deviceName} onChange={set("deviceName")} placeholder={t("devNamePh")} maxLength={80} />
            </label>
            <label>
              <span>{t("devType")}</span>
              <select value={form.deviceType} onChange={set("deviceType")}>
                {DEVICE_TYPES.map((v) => (
                  <option key={v} value={v}>
                    {t(`type_${v}` as keyof RemoteText)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{t("devOs")}</span>
              <select value={form.os} onChange={set("os")}>
                {OS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {v === "other" ? t("os_other") : l}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend>{t("problem")}</legend>
        <label>
          <span>{t("problemTitle")}</span>
          <input value={form.title} onChange={set("title")} placeholder={t("problemTitlePh")} maxLength={160} />
        </label>
        <label>
          <span>{t("problemDesc")}</span>
          <textarea rows={5} value={form.description} onChange={set("description")} placeholder={t("problemDescPh")} maxLength={5000} required />
        </label>
        <div className="fk-ra-form__row">
          <label>
            <span>{t("urgency")}</span>
            <select value={form.urgency} onChange={set("urgency")}>
              {(["low", "normal", "high", "urgent"] as const).map((v) => (
                <option key={v} value={v}>
                  {t(`urg_${v}`)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{t("comm")}</span>
            <select value={form.communication} onChange={set("communication")}>
              {(["email", "phone", "fockis_messages", "video_meeting"] as const).map((v) => (
                <option key={v} value={v}>
                  {t(`comm_${v}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>{t("preferred")}</legend>
        <div className="fk-ra-form__row">
          <label>
            <span>{t("date")}</span>
            <input type="date" value={form.preferredDate} min={new Date().toISOString().slice(0, 10)} onChange={set("preferredDate")} />
          </label>
          <label>
            <span>{t("time")}</span>
            <input type="time" value={form.preferredTime} onChange={set("preferredTime")} />
          </label>
          <label>
            <span>{t("timeZone")}</span>
            <input value={form.timeZone} onChange={set("timeZone")} maxLength={60} />
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>{t("attachments")}</legend>
        <input type="file" multiple accept="image/*,.pdf,.txt,.doc,.docx" onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 8))} />
        <p className="fk-ra-muted">{t("attachHelp")}</p>
      </fieldset>

      <fieldset>
        <legend>{t("consentTitle")}</legend>
        {CONSENTS.map((k) => (
          <label key={k} className="fk-ra-check">
            <input type="checkbox" checked={Boolean(consents[k])} onChange={(e) => setConsents((c) => ({ ...c, [k]: e.target.checked }))} />
            <span>{t(`consent_${k}`)}</span>
          </label>
        ))}
        <label className="fk-ra-check fk-ra-check--ack">
          <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
          <span>{t("ackLabel")}</span>
        </label>
      </fieldset>

      {error && (
        <p className="fk-ra-error" role="alert">
          {error}
        </p>
      )}
      <div className="fk-ra-actions">
        <Link to="/help" className="fk-ra-btn fk-ra-btn--outline">
          {t("cancel")}
        </Link>
        <button type="submit" className="fk-ra-btn fk-ra-btn--primary" disabled={busy}>
          {busy ? t("sending") : t("submit")}
        </button>
      </div>
    </form>
  );
}

/** /help/remote-assist */
export function RemoteAssistRequestPage() {
  const { t } = useRT();
  return (
    <HelpShell>
      <div className="fk-ra-page">
        <PageHead t={t} title={t("rqTitle")} sub={t("rqSub")} icon={<Monitor size={26} />} />
        <SignedIn t={t}>
          <RequestContent t={t} />
        </SignedIn>
      </div>
    </HelpShell>
  );
}
