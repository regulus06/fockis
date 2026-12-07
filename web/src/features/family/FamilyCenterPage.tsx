import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, Navigate, NavLink, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronRight,
  Clock,
  LayoutDashboard,
  LoaderCircle,
  Lock,
  Settings,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";

import HelpShell from "../support/components/HelpShell";
import { getToken } from "../../utils/auth";
import { familyApi, type FamilyLinkView, type FamilyMe, type FamilyOverview, type FamilyRequest, type FeatureKey, type RestrictionState } from "./familyApi";
import { familyError, featureLabel, loadFamilyMe, Notice, setFamilyMe, useFamilyMe, useFamilyText, useReauthRunner } from "./familyShared";
import type { FamilyText, FT } from "./familyI18n";
import "./Family.scss";

const SECTIONS = [
  { key: "", label: "nav_overview", icon: LayoutDashboard },
  { key: "children", label: "nav_children", icon: Users },
  { key: "add", label: "nav_add", icon: UserPlus },
  { key: "restrictions", label: "nav_restrictions", icon: Lock },
  { key: "approvals", label: "nav_approvals", icon: CheckCircle2 },
  { key: "activity", label: "nav_activity", icon: Activity },
  { key: "settings", label: "nav_settings", icon: Settings },
] as const;
type SectionKey = (typeof SECTIONS)[number]["key"];

const COUNTRIES = ["HT", "US", "CA", "FR", "DO", "BS", "BR", "CL", "MX", "BE", "CH", "GB", "ES", "SN", "CI", "CM", "BJ", "TG", "ML", "BF", "CD", "CG", "GA", "MG", "GP", "MQ", "GF", "TC", "JM", "PR"];

/** /settings/family — the one Family Center behind every entry point. */
export default function FamilyCenterPage() {
  const { pathname, search } = useLocation();
  if (!getToken()) return <Navigate to={`/login?returnTo=${encodeURIComponent(pathname + search)}`} replace />;
  return (
    <HelpShell>
      <FamilyCenter />
    </HelpShell>
  );
}

function FamilyCenter() {
  const { t } = useFamilyText();
  const { data, error, loading, reload } = useFamilyMe();
  return (
    <div className="fk-fam">
      <header className="fk-fam-hero">
        <span className="fk-fam-hero__icon" aria-hidden="true">
          <Users size={34} />
        </span>
        <div>
          <h1>{data?.role === "teen" ? t("teenTitle") : t("centerTitle")}</h1>
          <p>{data?.role === "teen" ? t("tv_intro") : t("centerSub")}</p>
        </div>
      </header>
      {loading && !data ? (
        <p className="fk-fam-muted" role="status">
          <LoaderCircle size={16} className="fk-fam-spin" aria-hidden="true" /> {t("loading")}
        </p>
      ) : error && !data ? (
        <p className="fk-fam-error" role="alert">
          {t("loadError")}{" "}
          <button type="button" className="fk-fam-link" onClick={() => void reload()}>
            {t("retry")}
          </button>
        </p>
      ) : data?.role === "guardian" ? (
        <GuardianCenter t={t} />
      ) : data?.role === "adult" ? (
        <GuardianSetup t={t} />
      ) : data?.role === "teen" ? (
        <TeenView t={t} me={data} />
      ) : data?.role === "unknown" ? (
        <div className="fk-fam-panel">
          <p>{t("unknownAge")}</p>
          <Link className="fk-fam-btn" to="/settings/age-assurance">
            {t("addDob")}
          </Link>
        </div>
      ) : (
        <div className="fk-fam-panel">
          <p>{t("notEligible")}</p>
        </div>
      )}
    </div>
  );
}

/* ================================================================== guardian setup */

function GuardianSetup({ t }: { t: FT }) {
  const navigate = useNavigate();
  const { run, dialog } = useReauthRunner(t);
  const [attest, setAttest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!attest) return;
    setBusy(true);
    setErr("");
    try {
      await run(async () => {
        setFamilyMe(await familyApi.activate());
      });
      navigate("/settings/family", { replace: true });
    } catch (x) {
      setErr(familyError(t, x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="fk-fam-panel fk-fam-setup" onSubmit={submit}>
      <h2>{t("setupTitle")}</h2>
      <p>{t("setupIntro")}</p>
      <ol className="fk-fam-steps">
        {(["setupStep1", "setupStep2", "setupStep3", "setupStep4"] as const).map((k, i) => (
          <li key={k}>
            <span aria-hidden="true">{i + 1}</span> {t(k)}
          </li>
        ))}
      </ol>
      <label className="fk-fam-check">
        <input type="checkbox" checked={attest} onChange={(e) => setAttest(e.target.checked)} />
        <span>{t("setupAttest")}</span>
      </label>
      <p className="fk-fam-muted">
        <ShieldCheck size={15} aria-hidden="true" /> {t("setupHonest")}
      </p>
      <Notice kind="error">{err}</Notice>
      <div className="fk-fam-actions">
        <Link className="fk-fam-btn fk-fam-btn--ghost" to="/family?from=settings">
          {t("learnMore")}
        </Link>
        <button type="submit" className="fk-fam-btn" disabled={!attest || busy}>
          {busy ? t("saving") : t("setupBtn")}
        </button>
      </div>
      {dialog}
    </form>
  );
}

/* ================================================================== guardian center */

function useOverview() {
  const [data, setData] = useState<FamilyOverview | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    setError(false);
    try {
      setData(await familyApi.overview());
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const apply = useCallback((d: FamilyOverview) => {
    setData(d);
    void loadFamilyMe(true);
  }, []);
  return { data, error, load, apply };
}

function GuardianCenter({ t }: { t: FT }) {
  const params = useParams();
  const section = (params.section ?? "") as SectionKey;
  const known = SECTIONS.some((s) => s.key === section);
  const { data, error, load, apply } = useOverview();
  if (!known) return <Navigate to="/settings/family" replace />;
  const pending = data?.requests.filter((r) => r.status === "pending").length ?? 0;
  return (
    <div className="fk-fam-layout">
      <nav className="fk-fam-nav" aria-label={t("centerTitle")}>
        {SECTIONS.map(({ key, label, icon: Icon }) => (
          <NavLink key={key} end to={key ? `/settings/family/${key}` : "/settings/family"} className={({ isActive }) => `fk-fam-nav__item${isActive ? " is-active" : ""}`}>
            <Icon size={18} aria-hidden="true" />
            <span>{t(label)}</span>
            {key === "approvals" && pending > 0 && <em className="fk-fam-badge">{pending}</em>}
          </NavLink>
        ))}
        <p className="fk-fam-nav__note">{t("notYet")}</p>
      </nav>
      <div className="fk-fam-main">
        {error && !data ? (
          <p className="fk-fam-error" role="alert">
            {t("loadError")}{" "}
            <button type="button" className="fk-fam-link" onClick={() => void load()}>
              {t("retry")}
            </button>
          </p>
        ) : !data ? (
          <p className="fk-fam-muted" role="status">
            <LoaderCircle size={16} className="fk-fam-spin" aria-hidden="true" /> {t("loading")}
          </p>
        ) : section === "" ? (
          <Overview t={t} data={data} apply={apply} />
        ) : section === "children" ? (
          <MyFamily t={t} data={data} apply={apply} />
        ) : section === "add" ? (
          <AddTeen t={t} onSent={load} />
        ) : section === "restrictions" ? (
          <Restrictions t={t} data={data} apply={apply} />
        ) : section === "approvals" ? (
          <Approvals t={t} data={data} apply={apply} />
        ) : section === "activity" ? (
          <ActivityView t={t} data={data} />
        ) : (
          <AlertSettings t={t} />
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className={`fk-fam-stat${warn && value ? " is-warn" : ""}`}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function Overview({ t, data, apply }: { t: FT; data: FamilyOverview; apply: (d: FamilyOverview) => void }) {
  const navigate = useNavigate();
  const pending = data.requests.filter((r) => r.status === "pending").length;
  const attention = data.teens.filter((l) => l.status === "suspended").length + data.incoming.length;
  const status = !data.teens.length ? t("ov_statusEmpty") : attention ? t("ov_statusAttention") : t("ov_statusOk");
  return (
    <>
      <div className="fk-fam-stats">
        <Stat label={t("ov_teens")} value={data.teens.filter((l) => l.status === "active").length} />
        <Stat label={t("ov_invites")} value={data.invitations.length} />
        <Stat label={t("ov_requests")} value={pending} warn />
        <Stat label={t("ov_attention")} value={attention} warn />
      </div>
      <section className="fk-fam-panel">
        <h2>{t("ov_status")}</h2>
        <p className={attention ? "fk-fam-warn" : "fk-fam-ok"}>
          {attention ? <AlertTriangle size={16} aria-hidden="true" /> : <ShieldCheck size={16} aria-hidden="true" />} {status}
        </p>
        <div className="fk-fam-quick">
          <button type="button" onClick={() => navigate("/settings/family/add?mode=new")}>
            <UserPlus size={18} aria-hidden="true" /> {t("qa_add")}
          </button>
          <button type="button" onClick={() => navigate("/settings/family/add")}>
            <Users size={18} aria-hidden="true" /> {t("qa_connect")}
          </button>
          <button type="button" onClick={() => navigate("/settings/family/restrictions")}>
            <Lock size={18} aria-hidden="true" /> {t("qa_restrict")}
          </button>
          <button type="button" onClick={() => navigate("/settings/family/approvals")}>
            <CheckCircle2 size={18} aria-hidden="true" /> {t("qa_review")}
          </button>
          <button type="button" onClick={() => navigate("/settings/family/activity")}>
            <Bell size={18} aria-hidden="true" /> {t("qa_alerts")}
          </button>
        </div>
      </section>
      <Incoming t={t} data={data} apply={apply} />
      <section className="fk-fam-panel">
        <h2>{t("nav_children")}</h2>
        {data.teens.length ? <TeenList t={t} links={data.teens} apply={apply} compact /> : <p className="fk-fam-muted">{t("emptyTeens")}</p>}
      </section>
    </>
  );
}

function Incoming({ t, data, apply }: { t: FT; data: FamilyOverview; apply: (d: FamilyOverview) => void }) {
  const { run, dialog } = useReauthRunner(t);
  const [err, setErr] = useState("");
  if (!data.incoming.length) return null;
  const answer = async (id: string, accept: boolean) => {
    setErr("");
    try {
      await run(async () => apply(await familyApi.answerTeen(id, accept)));
    } catch (e) {
      setErr(familyError(t, e));
    }
  };
  return (
    <section className="fk-fam-panel">
      <h2>{t("incomingTitle")}</h2>
      <ul className="fk-fam-list">
        {data.incoming.map((l) => (
          <li key={l.id}>
            <div>
              <strong>{l.teen?.name || l.teen?.username}</strong>
              <span className="fk-fam-muted">
                {t(`rel_${l.relationship}` as keyof FamilyText)} · {l.expiresAt ? t("expires", { date: new Date(l.expiresAt).toLocaleDateString() }) : ""}
              </span>
            </div>
            <div className="fk-fam-row-actions">
              <button type="button" className="fk-fam-btn fk-fam-btn--ghost" onClick={() => void answer(l.id, false)}>
                {t("decline")}
              </button>
              <button type="button" className="fk-fam-btn" onClick={() => void answer(l.id, true)}>
                {t("accept")}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <Notice kind="error">{err}</Notice>
      {dialog}
    </section>
  );
}

function TeenList({ t, links, apply, compact }: { t: FT; links: FamilyLinkView[]; apply: (d: FamilyOverview) => void; compact?: boolean }) {
  const { date } = useFamilyText();
  const { run, dialog } = useReauthRunner(t);
  const navigate = useNavigate();
  const [err, setErr] = useState("");
  const end = async (l: FamilyLinkView) => {
    if (!window.confirm(t("endConfirm", { name: l.teen?.name ?? "" }))) return;
    setErr("");
    try {
      await run(async () => apply(await familyApi.revoke(l.id)));
    } catch (e) {
      setErr(familyError(t, e));
    }
  };
  return (
    <>
      <ul className="fk-fam-list">
        {links.map((l) => {
          const limited = Object.values(l.restrictions).filter((s) => s !== "allowed").length;
          return (
            <li key={l.id}>
              <div>
                <strong>{l.teen?.name || l.teen?.username}</strong>
                <span className="fk-fam-muted">
                  @{l.teen?.username} · {t(`rel_${l.relationship}` as keyof FamilyText)} · <span className={l.status === "active" ? "fk-fam-ok" : "fk-fam-warn"}>{t(`st_${l.status}` as keyof FamilyText)}</span>
                </span>
                <span className="fk-fam-muted">
                  {t("lastSignIn", { date: date(l.teen?.lastSignInAt) || t("never") })} · {t("teenRestricted", { n: limited })}
                </span>
              </div>
              <div className="fk-fam-row-actions">
                <button type="button" className="fk-fam-btn fk-fam-btn--ghost" onClick={() => navigate(`/settings/family/restrictions?teen=${l.id}`)}>
                  {t("qa_restrict")} <ChevronRight size={15} aria-hidden="true" />
                </button>
                {!compact && (
                  <button type="button" className="fk-fam-btn fk-fam-btn--danger" onClick={() => void end(l)}>
                    {t("endSupervision")}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <Notice kind="error">{err}</Notice>
      {dialog}
    </>
  );
}

function MyFamily({ t, data, apply }: { t: FT; data: FamilyOverview; apply: (d: FamilyOverview) => void }) {
  const { date } = useFamilyText();
  const cancel = async (id: string) => {
    await familyApi.cancelInvite(id);
    apply(await familyApi.overview());
  };
  return (
    <>
      <section className="fk-fam-panel">
        <h2>{t("nav_children")}</h2>
        {data.teens.length ? <TeenList t={t} links={data.teens} apply={apply} /> : <p className="fk-fam-muted">{t("emptyTeens")}</p>}
      </section>
      <Incoming t={t} data={data} apply={apply} />
      {data.invitations.length > 0 && (
        <section className="fk-fam-panel">
          <h2>{t("ov_invites")}</h2>
          <ul className="fk-fam-list">
            {data.invitations.map((l) => (
              <li key={l.id}>
                <div>
                  <strong>{t("invitedAs", { who: l.invitedAs })}</strong>
                  <span className="fk-fam-muted">{l.expiresAt ? t("expires", { date: date(l.expiresAt) }) : ""}</span>
                </div>
                <button type="button" className="fk-fam-btn fk-fam-btn--ghost" onClick={() => void cancel(l.id)}>
                  {t("cancelInvite")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {data.past.length > 0 && (
        <section className="fk-fam-panel">
          <h2>{t("pastTitle")}</h2>
          <ul className="fk-fam-list">
            {data.past.map((l) => (
              <li key={l.id}>
                <div>
                  <strong>{l.teen?.name || l.invitedAs}</strong>
                  <span className="fk-fam-muted">
                    {t(`st_${l.status}` as keyof FamilyText)} {l.endedAt ? `· ${date(l.endedAt)}` : ""}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function AddTeen({ t, onSent }: { t: FT; onSent: () => void }) {
  const { search } = useLocation();
  const { run, dialog } = useReauthRunner(t);
  const [mode, setMode] = useState<"existing" | "new">(new URLSearchParams(search).get("mode") === "new" ? "new" : "existing");
  const [f, setF] = useState({ identifier: "", firstName: "", email: "", dateOfBirth: "", countryCode: "HT", relationship: "parent" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((v) => ({ ...v, [k]: e.target.value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await run(async () => {
        await familyApi.invite(mode === "new" ? { mode, firstName: f.firstName, email: f.email, dateOfBirth: f.dateOfBirth, countryCode: f.countryCode, relationship: f.relationship } : { mode, identifier: f.identifier, relationship: f.relationship });
      });
      setMsg({ kind: "ok", text: t("inviteSent") });
      setF((v) => ({ ...v, identifier: "", firstName: "", email: "", dateOfBirth: "" }));
      onSent();
    } catch (x) {
      const text = familyError(t, x);
      if (text) setMsg({ kind: "error", text });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="fk-fam-panel" onSubmit={submit}>
      <h2>{t("addTitle")}</h2>
      <div className="fk-fam-seg" role="radiogroup" aria-label={t("addTitle")}>
        {(["existing", "new"] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? "is-on" : ""} onClick={() => setMode(m)}>
            {m === "existing" ? t("modeExisting") : t("modeNew")}
          </button>
        ))}
      </div>
      <p className="fk-fam-muted">{mode === "new" ? t("newNote") : t("existingNote")}</p>
      <div className="fk-fam-grid">
        {mode === "existing" ? (
          <label className="fk-fam-field fk-fam-field--wide">
            <span>{t("identifier")}</span>
            <input required value={f.identifier} onChange={set("identifier")} autoComplete="off" />
          </label>
        ) : (
          <>
            <label className="fk-fam-field">
              <span>{t("firstName")}</span>
              <input required maxLength={60} value={f.firstName} onChange={set("firstName")} autoComplete="off" />
            </label>
            <label className="fk-fam-field">
              <span>{t("email")}</span>
              <input required type="email" value={f.email} onChange={set("email")} autoComplete="off" />
            </label>
            <label className="fk-fam-field">
              <span>{t("dob")}</span>
              <input required type="date" value={f.dateOfBirth} onChange={set("dateOfBirth")} max={new Date().toISOString().slice(0, 10)} />
            </label>
            <label className="fk-fam-field">
              <span>{t("country")}</span>
              <select value={f.countryCode} onChange={set("countryCode")}>
                {COUNTRIES.map((c) => (
                  <option key={c} value={c}>
                    {regionName(c)}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <label className="fk-fam-field">
          <span>{t("relationship")}</span>
          <select value={f.relationship} onChange={set("relationship")}>
            {(["parent", "legal_guardian", "other_guardian"] as const).map((r) => (
              <option key={r} value={r}>
                {t(`rel_${r}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <div className="fk-fam-actions">
        <button type="submit" className="fk-fam-btn" disabled={busy}>
          {busy ? t("saving") : t("sendInvite")}
        </button>
      </div>
      {dialog}
    </form>
  );
}

function regionName(code: string) {
  try {
    return new Intl.DisplayNames([document.documentElement.lang || "en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function Restrictions({ t, data, apply }: { t: FT; data: FamilyOverview; apply: (d: FamilyOverview) => void }) {
  const { search } = useLocation();
  const { date } = useFamilyText();
  const active = data.teens.filter((l) => l.status === "active");
  const [linkId, setLinkId] = useState(new URLSearchParams(search).get("teen") ?? active[0]?.id ?? "");
  const link = active.find((l) => l.id === linkId) ?? active[0];
  const [draft, setDraft] = useState<Record<string, RestrictionState>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  useEffect(() => {
    setDraft(link ? { ...link.restrictions } : {});
    setMsg(null);
  }, [link]);
  if (!link) return <section className="fk-fam-panel"><h2>{t("restrTitle")}</h2><p className="fk-fam-muted">{t("restrNone")}</p></section>;
  const dirty = data.features.some((f) => draft[f] !== link.restrictions[f]);
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      apply(await familyApi.setRestrictions(link.id, draft as Record<FeatureKey, RestrictionState>));
      setMsg({ kind: "ok", text: t("saved") });
    } catch (e) {
      setMsg({ kind: "error", text: familyError(t, e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="fk-fam-panel">
      <h2>{t("restrTitle")}</h2>
      <p className="fk-fam-muted">{t("restrIntro")}</p>
      {active.length > 1 && (
        <label className="fk-fam-field fk-fam-field--inline">
          <span>{t("chooseTeen")}</span>
          <select value={link.id} onChange={(e) => setLinkId(e.target.value)}>
            {active.map((l) => (
              <option key={l.id} value={l.id}>
                {l.teen?.name || l.teen?.username}
              </option>
            ))}
          </select>
        </label>
      )}
      <ul className="fk-fam-restr">
        {data.features.map((f) => {
          const grant = link.grants.find((g) => g.feature === f);
          return (
            <li key={f}>
              <div>
                <strong>{featureLabel(t, f)}</strong>
                {grant && draft[f] !== "allowed" && (
                  <span className="fk-fam-ok">
                    <Clock size={13} aria-hidden="true" /> {t("grantUntil", { date: date(grant.until, true) })}
                  </span>
                )}
              </div>
              <select aria-label={featureLabel(t, f)} value={draft[f] ?? "allowed"} onChange={(e) => setDraft((d) => ({ ...d, [f]: e.target.value as RestrictionState }))} className={`is-${draft[f] ?? "allowed"}`}>
                {(["allowed", "requires_approval", "restricted"] as const).map((s) => (
                  <option key={s} value={s}>
                    {t(`s_${s}`)}
                  </option>
                ))}
              </select>
            </li>
          );
        })}
      </ul>
      <p className="fk-fam-note">{t("restrAlways")}</p>
      <p className="fk-fam-note">{t("restrMandatory")}</p>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <div className="fk-fam-actions fk-fam-actions--sticky">
        <button type="button" className="fk-fam-btn" disabled={!dirty || busy} onClick={() => void save()}>
          {busy ? t("saving") : t("save")}
        </button>
      </div>
    </section>
  );
}

function RequestRow({ t, r, children }: { t: FT; r: FamilyRequest; children?: React.ReactNode }) {
  const { date } = useFamilyText();
  const title = r.type === "safety_help" ? t("req_safety_help") : t(r.type === "feature_access" ? "req_feature_access" : "req_restriction_review", { feature: featureLabel(t, r.feature) });
  return (
    <li>
      <div>
        <strong>
          {r.teenName ? `${r.teenName} — ` : ""}
          {title}
        </strong>
        {r.message && <span className="fk-fam-quote">“{r.message}”</span>}
        <span className="fk-fam-muted">
          {date(r.createdAt, true)} · {t(`rs_${r.status}` as keyof FamilyText)}
        </span>
      </div>
      {children}
    </li>
  );
}

function Approvals({ t, data, apply }: { t: FT; data: FamilyOverview; apply: (d: FamilyOverview) => void }) {
  const [dur, setDur] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  const decide = async (id: string, action: "approve" | "decline") => {
    setErr("");
    try {
      apply(await familyApi.decide(id, action, dur[id] ?? "1d"));
    } catch (e) {
      setErr(familyError(t, e));
    }
  };
  const pending = data.requests.filter((r) => r.status === "pending");
  const past = data.requests.filter((r) => r.status !== "pending");
  return (
    <section className="fk-fam-panel">
      <h2>{t("apprTitle")}</h2>
      {!pending.length && <p className="fk-fam-muted">{t("apprNone")}</p>}
      <ul className="fk-fam-list">
        {pending.map((r) => (
          <RequestRow key={r.id} t={t} r={r}>
            <div className="fk-fam-row-actions">
              <label className="fk-fam-field fk-fam-field--inline">
                <span>{t("dur")}</span>
                <select value={dur[r.id] ?? "1d"} onChange={(e) => setDur((d) => ({ ...d, [r.id]: e.target.value }))}>
                  {(["1h", "1d", "7d", "always"] as const).map((d) => (
                    <option key={d} value={d}>
                      {t(`dur_${d}`)}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="fk-fam-btn fk-fam-btn--ghost" onClick={() => void decide(r.id, "decline")}>
                {t("decline")}
              </button>
              <button type="button" className="fk-fam-btn" onClick={() => void decide(r.id, "approve")}>
                {t("approve")}
              </button>
            </div>
          </RequestRow>
        ))}
      </ul>
      <Notice kind="error">{err}</Notice>
      {past.length > 0 && (
        <>
          <h3>{t("tv_myRequests")}</h3>
          <ul className="fk-fam-list fk-fam-list--quiet">
            {past.slice(0, 20).map((r) => (
              <RequestRow key={r.id} t={t} r={r} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function ActivityView({ t, data }: { t: FT; data: FamilyOverview }) {
  const { date } = useFamilyText();
  const rows = useMemo(
    () =>
      [...data.teens, ...data.invitations, ...data.past]
        .flatMap((l) => l.history.map((h) => ({ ...h, who: l.teen?.name || l.invitedAs })))
        .sort((a, b) => String(b.at).localeCompare(String(a.at)))
        .slice(0, 30),
    [data],
  );
  return (
    <>
      <section className="fk-fam-panel">
        <h2>{t("actTitle")}</h2>
        <p className="fk-fam-muted">{t("actIntro")}</p>
        <ul className="fk-fam-list">
          {data.teens.map((l) => (
            <li key={l.id}>
              <div>
                <strong>{l.teen?.name}</strong>
                <span className="fk-fam-muted">{t("lastSignIn", { date: date(l.teen?.lastSignInAt, true) || t("never") })}</span>
                <span className="fk-fam-muted">{t("lastActive", { date: date(l.teen?.lastActiveAt, true) || t("never") })}</span>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="fk-fam-panel">
        <h2>{t("actHistory")}</h2>
        <ul className="fk-fam-timeline">
          {rows.map((h, i) => (
            <li key={i}>
              <time>{date(h.at, true)}</time>
              <span>
                {h.who ? `${h.who} — ` : ""}
                {t(`h_${h.action}` as keyof FamilyText)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function AlertSettings({ t }: { t: FT }) {
  const [prefs, setPrefs] = useState<Record<string, boolean> | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    familyApi.alerts({}).then((r) => setPrefs(r.alerts), () => setErr(t("loadError")));
  }, [t]);
  const toggle = async (k: string, v: boolean) => {
    setPrefs((p) => ({ ...(p ?? {}), [k]: v }));
    try {
      setPrefs((await familyApi.alerts({ [k]: v })).alerts);
    } catch (e) {
      setErr(familyError(t, e));
    }
  };
  return (
    <section className="fk-fam-panel">
      <h2>{t("alertsTitle")}</h2>
      {prefs ? (
        (["requests", "relationshipChanges", "email"] as const).map((k) => (
          <label key={k} className="fk-fam-check">
            <input type="checkbox" checked={prefs[k] !== false} onChange={(e) => void toggle(k, e.target.checked)} />
            <span>{t(`al_${k}`)}</span>
          </label>
        ))
      ) : (
        <p className="fk-fam-muted">{t("loading")}</p>
      )}
      <Notice kind="error">{err}</Notice>
      <p className="fk-fam-note">{t("notYet")}</p>
    </section>
  );
}

/* ================================================================== teen view */

function TeenView({ t, me }: { t: FT; me: FamilyMe }) {
  const { date } = useFamilyText();
  const teen = me.teen!;
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [confirm, setConfirm] = useState<Record<string, boolean>>({});
  const [req, setReq] = useState({ type: "feature_access", feature: "", message: "" });
  const [ask, setAsk] = useState({ identifier: "", relationship: "parent" });
  const [report, setReport] = useState<{ id: string; text: string } | null>(null);
  const limited = me.features.filter((f) => teen.access[f] === "restricted" || teen.access[f] === "requires_approval");

  const act = async (fn: () => Promise<FamilyMe | { message: string } | void>, ok: string) => {
    setMsg(null);
    try {
      const r = await fn();
      if (r && "role" in r) setFamilyMe(r);
      else await loadFamilyMe(true);
      setMsg({ kind: "ok", text: ok });
    } catch (e) {
      setMsg({ kind: "error", text: familyError(t, e) });
    }
  };

  return (
    <div className="fk-fam-teen">
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      {teen.invitations.length > 0 && (
        <section className="fk-fam-panel fk-fam-panel--accent">
          <h2>{t("tv_invites")}</h2>
          <p className="fk-fam-muted">{t("jn_what")}</p>
          <ul className="fk-fam-list">
            {teen.invitations.map((i) => (
              <li key={i.linkId}>
                <div>
                  <strong>{i.guardianName}</strong>
                  <span className="fk-fam-muted">
                    {t(`rel_${i.relationship}` as keyof FamilyText)} · {t("expires", { date: date(i.expiresAt) })}
                  </span>
                  <label className="fk-fam-check">
                    <input type="checkbox" checked={Boolean(confirm[i.linkId])} onChange={(e) => setConfirm((c) => ({ ...c, [i.linkId]: e.target.checked }))} />
                    <span>{t("tv_acceptConfirm", { name: i.guardianName })}</span>
                  </label>
                </div>
                <div className="fk-fam-row-actions">
                  <button type="button" className="fk-fam-btn fk-fam-btn--ghost" onClick={() => void act(() => familyApi.respond({ linkId: i.linkId, accept: false }), t("jn_declined"))}>
                    {t("decline")}
                  </button>
                  <button type="button" className="fk-fam-btn" disabled={!confirm[i.linkId]} onClick={() => void act(() => familyApi.respond({ linkId: i.linkId, accept: true, confirm: true }), t("jn_done"))}>
                    {t("accept")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="fk-fam-panel">
        <h2>{t("tv_guardians")}</h2>
        {teen.guardians.length ? (
          <ul className="fk-fam-list">
            {teen.guardians.map((g) => (
              <li key={g.linkId}>
                <div>
                  <strong>{g.name || g.username}</strong>
                  <span className="fk-fam-muted">
                    {t(`rel_${g.relationship}` as keyof FamilyText)} · {t(`st_${g.status}` as keyof FamilyText)} · {t("since", { date: date(g.since) })}
                  </span>
                </div>
                <button type="button" className="fk-fam-btn fk-fam-btn--ghost" onClick={() => setReport({ id: g.linkId, text: "" })}>
                  {t("tv_report")}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="fk-fam-muted">{t("tv_noGuardian")}</p>
        )}
        {report && (
          <div className="fk-fam-report">
            <p>{t("tv_reportText")}</p>
            <textarea maxLength={500} value={report.text} onChange={(e) => setReport({ ...report, text: e.target.value })} aria-label={t("tv_reqMessage")} />
            <div className="fk-fam-actions">
              <button type="button" className="fk-fam-btn fk-fam-btn--ghost" onClick={() => setReport(null)}>
                {t("cancel")}
              </button>
              <button
                type="button"
                className="fk-fam-btn fk-fam-btn--danger"
                onClick={() => {
                  const r = report;
                  setReport(null);
                  void act(() => familyApi.report(r.id, r.text), t("tv_reported"));
                }}
              >
                {t("tv_reportSend")}
              </button>
            </div>
          </div>
        )}
        <form
          className="fk-fam-inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            void act(() => familyApi.requestGuardian(ask.identifier, ask.relationship), t("tv_askSent")).then(() => setAsk((a) => ({ ...a, identifier: "" })));
          }}
        >
          <h3>{t("tv_askGuardian")}</h3>
          <div className="fk-fam-grid">
            <label className="fk-fam-field">
              <span>{t("tv_askIdentifier")}</span>
              <input required value={ask.identifier} onChange={(e) => setAsk({ ...ask, identifier: e.target.value })} />
            </label>
            <label className="fk-fam-field">
              <span>{t("relationship")}</span>
              <select value={ask.relationship} onChange={(e) => setAsk({ ...ask, relationship: e.target.value })}>
                {(["parent", "legal_guardian", "other_guardian"] as const).map((r) => (
                  <option key={r} value={r}>
                    {t(`rel_${r}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button type="submit" className="fk-fam-btn fk-fam-btn--ghost">
            {t("tv_askSend")}
          </button>
          {teen.outgoing.length > 0 && (
            <ul className="fk-fam-list fk-fam-list--quiet">
              {teen.outgoing.map((o) => (
                <li key={o.linkId}>
                  <span>
                    {t("tv_outgoing")}: {o.identifier} · {t("expires", { date: date(o.expiresAt) })}
                  </span>
                  <button type="button" className="fk-fam-link" onClick={() => void act(() => familyApi.cancelOwnRequest(o.linkId), t("sent"))}>
                    {t("cancel")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </form>
      </section>

      <section className="fk-fam-panel">
        <h2>{t("tv_access")}</h2>
        <ul className="fk-fam-restr fk-fam-restr--read">
          {me.features.map((f) => (
            <li key={f}>
              <strong>{featureLabel(t, f)}</strong>
              <span className={`fk-fam-pill is-${teen.access[f]}`}>{t(`s_${teen.access[f]}` as keyof FamilyText)}</span>
            </li>
          ))}
        </ul>
        <p className="fk-fam-note">{t("restrMandatory")}</p>
        <p className="fk-fam-note">{t("restrAlways")}</p>
      </section>

      {teen.supervised && (
        <section className="fk-fam-panel">
          <h2>{t("tv_request")}</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void act(() => familyApi.createRequest(req), t("rs_asked")).then(() => setReq((r) => ({ ...r, message: "" })));
            }}
          >
            <div className="fk-fam-grid">
              <label className="fk-fam-field">
                <span>{t("tv_reqType")}</span>
                <select value={req.type} onChange={(e) => setReq({ ...req, type: e.target.value })}>
                  <option value="feature_access">{t("req_feature_access", { feature: "…" })}</option>
                  <option value="restriction_review">{t("req_restriction_review", { feature: "…" })}</option>
                  <option value="safety_help">{t("req_safety_help")}</option>
                </select>
              </label>
              {req.type !== "safety_help" && (
                <label className="fk-fam-field">
                  <span>{t("tv_reqFeature")}</span>
                  <select required value={req.feature} onChange={(e) => setReq({ ...req, feature: e.target.value })}>
                    <option value="">—</option>
                    {limited.map((f) => (
                      <option key={f} value={f}>
                        {featureLabel(t, f)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="fk-fam-field fk-fam-field--wide">
                <span>{t("tv_reqMessage")}</span>
                <textarea maxLength={500} value={req.message} onChange={(e) => setReq({ ...req, message: e.target.value })} />
              </label>
            </div>
            <button type="submit" className="fk-fam-btn">
              {t("tv_reqSend")}
            </button>
          </form>
          {teen.requests.length > 0 && (
            <>
              <h3>{t("tv_myRequests")}</h3>
              <ul className="fk-fam-list fk-fam-list--quiet">
                {teen.requests.map((r) => (
                  <RequestRow key={r.id} t={t} r={{ ...r, teenName: "" }} />
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      <section className="fk-fam-panel fk-fam-two">
        <div>
          <h2>{t("tv_shared")}</h2>
          <ul className="fk-fam-bullets">
            {teen.sharedWithGuardians.map((k) => (
              <li key={k}>{t(`sh_${k}` as keyof FamilyText)}</li>
            ))}
          </ul>
        </div>
        <div>
          <h2>{t("tv_notShared")}</h2>
          <ul className="fk-fam-bullets fk-fam-bullets--no">
            {teen.notShared.map((k) => (
              <li key={k}>{t(`ns_${k}` as keyof FamilyText)}</li>
            ))}
          </ul>
        </div>
      </section>
      <Link className="fk-fam-safety" to="/settings/policy/safety">
        <ShieldCheck size={18} aria-hidden="true" /> {t("tv_safety")}
      </Link>
    </div>
  );
}
