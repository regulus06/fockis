import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Check, Loader2, Lock, X } from "lucide-react";

import { getToken } from "../../utils/auth";
import PortfolioHeader from "./PortfolioHeader";
import { FIELD_ICONS } from "./PortfolioHome";
import { TemplateThumb } from "./PortfolioExplore";
import { errorText, portfolioApi, type Lean, type MeResponse, type Visibility } from "./portfolioApi";
import "./Portfolio.scss";

const ACCOUNT_TYPES: [string, string, string][] = [
  ["student", "Student", "Show labs, coursework and certificates."],
  ["professional", "Professional", "Show projects, experience and results."],
  ["independent_learner", "Independent learner", "Document what you're teaching yourself."],
  ["freelancer", "Freelancer", "Show client work and services."],
  ["researcher", "Researcher", "Show research, papers and projects."],
  ["educator", "Educator", "Show courses, materials and projects."],
  ["other", "Other", "Start with the basics."],
];

const STEP_TITLES = ["About you", "Your profile", "Template", "Finish"];

type Catalog = Awaited<ReturnType<typeof portfolioApi.catalog>>;

/** Debounced live check of the portfolio address. */
export function useUsernameCheck(value: string) {
  const [state, setState] = useState<{ checking: boolean; available: boolean | null; reason: string | null }>({ checking: false, available: null, reason: null });
  const seq = useRef(0);
  useEffect(() => {
    const v = value.trim().toLowerCase();
    if (v.length < 3) {
      setState({ checking: false, available: null, reason: v ? "Use at least 3 characters." : null });
      return;
    }
    const n = ++seq.current;
    setState((s) => ({ ...s, checking: true }));
    const t = window.setTimeout(() => {
      portfolioApi.available(v).then(
        (r) => n === seq.current && setState({ checking: false, available: r.available, reason: r.reason }),
        () => n === seq.current && setState({ checking: false, available: null, reason: "Couldn't check this address. Try again." }),
      );
    }, 350);
    return () => window.clearTimeout(t);
  }, [value]);
  return state;
}

export default function PortfolioWizard() {
  const navigate = useNavigate();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loadError, setLoadError] = useState("");
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);

  const [accountType, setAccountType] = useState("student");
  const [field, setField] = useState("");
  const [profile, setProfile] = useState<Lean>({ fullName: "", title: "", school: "", program: "", expectedGraduation: "", country: "", city: "", bio: "" });
  const [username, setUsername] = useState("");
  const [templateKey, setTemplateKey] = useState("fockis-professional");
  const [edu, setEdu] = useState<Lean>({ school: "", degree: "", program: "", expectedGraduation: "" });
  const [skills, setSkills] = useState("");
  const [cert, setCert] = useState<Lean>({ title: "", issuer: "", issueDate: "" });
  const [publishAs, setPublishAs] = useState<Visibility>("public");
  const check = useUsernameCheck(username);

  useEffect(() => {
    if (!getToken()) return;
    portfolioApi.me().then(
      (r) => {
        setMe(r);
        setProfile((p) => ({ ...p, fullName: r.prefill.fullName, country: r.prefill.country, city: r.prefill.city }));
        setUsername(r.prefill.suggestedUsername);
      },
      (e) => setLoadError(errorText(e, "Portfolio isn't available right now.")),
    );
    portfolioApi.catalog().then(setCatalog, () => setCatalog({ fields: [], templates: [] }));
  }, []);

  const templates = useMemo(() => {
    const all = catalog?.templates ?? [];
    const match = all.filter((t) => t.field === field || t.field === "general");
    return match.length ? match : all;
  }, [catalog, field]);

  if (!getToken()) return <Navigate to="/login?returnTo=%2Fportfolio%2Fcreate" replace />;
  if (me?.portfolio) return <Navigate to="/portfolio/studio" replace />;

  const set = (k: string, v: string) => setProfile((p) => ({ ...p, [k]: v }));
  const student = accountType === "student";
  const canNext = [Boolean(accountType), profile.fullName.trim().length >= 2 && check.available === true, Boolean(templateKey), true][step];

  const body = () => {
    const skillRows = skills
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20)
      .map((name) => ({ name }));
    return {
      username: username.trim().toLowerCase(),
      templateKey,
      profile: { ...profile, accountType, field, ...(student ? {} : { school: "", program: "", expectedGraduation: "" }) },
      initial: {
        education: edu.school.trim() ? [edu] : [],
        skill: skillRows,
        certificate: cert.title.trim() ? [cert] : [],
      },
    };
  };

  const finish = async (publish: boolean) => {
    setBusy(true);
    setError("");
    try {
      await portfolioApi.create(body());
      if (publish) await portfolioApi.publish({ confirm: true, visibility: publishAs, discoverable: false, searchIndexing: false });
      navigate("/portfolio/studio", { replace: true, state: { created: true, published: publish } });
    } catch (e) {
      setError(errorText(e));
      setConfirm(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pf-wizard-page">
      <PortfolioHeader hasPortfolio={false} />
      <main className="pf-wizard">
        <Link to="/portfolio" className="pf-link">
          <ArrowLeft size={16} aria-hidden="true" /> Fockis Portfolio
        </Link>
        <h1>Create your portfolio</h1>
        <p className="pf-muted">
          <Lock size={14} aria-hidden="true" /> Your portfolio starts private. Nothing is visible to anyone until you publish it.
        </p>
        <ol className="pf-stepper" aria-label="Steps">
          {STEP_TITLES.map((t, i) => (
            <li key={t} className={i === step ? "is-active" : i < step ? "is-done" : undefined} aria-current={i === step ? "step" : undefined}>
              <span>{i < step ? <Check size={14} aria-hidden="true" /> : i + 1}</span>
              {t}
            </li>
          ))}
        </ol>

        {loadError && <p className="pf-error">{loadError}</p>}
        {me && !me.creationEnabled && <p className="pf-error">New portfolios aren't available right now. Please check back later.</p>}

        <div className="pf-wizard__card">
          {step === 0 && (
            <>
              <h2>What describes you best?</h2>
              <div className="pf-choice-grid" role="radiogroup" aria-label="Account type">
                {ACCOUNT_TYPES.map(([k, label, hint]) => (
                  <button key={k} type="button" role="radio" aria-checked={accountType === k} className={`pf-choice${accountType === k ? " is-on" : ""}`} onClick={() => setAccountType(k)}>
                    <strong>{label}</strong>
                    <span>{hint}</span>
                  </button>
                ))}
              </div>
              <h2>Your professional field</h2>
              <div className="pf-fieldpick" role="radiogroup" aria-label="Field">
                {(catalog?.fields ?? []).map((f) => {
                  const Icon = FIELD_ICONS[f.icon];
                  return (
                    <button key={f.key} type="button" role="radio" aria-checked={field === f.key} className={`pf-chip${field === f.key ? " is-on" : ""}`} onClick={() => setField(field === f.key ? "" : f.key)}>
                      {Icon && <Icon size={16} aria-hidden="true" />} {f.name}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <h2>Your profile</h2>
              <div className="pf-form2">
                <label className="pf-field-row">
                  <span>Full name *</span>
                  <input value={profile.fullName} maxLength={100} onChange={(e) => set("fullName", e.target.value)} autoComplete="name" />
                </label>
                <label className="pf-field-row">
                  <span>Professional title</span>
                  <input value={profile.title} maxLength={120} placeholder={student ? "e.g. Cybersecurity Student" : "e.g. Network Engineer"} onChange={(e) => set("title", e.target.value)} />
                </label>
                {student && (
                  <>
                    <label className="pf-field-row">
                      <span>School or university</span>
                      <input value={profile.school} maxLength={140} onChange={(e) => set("school", e.target.value)} />
                    </label>
                    <label className="pf-field-row">
                      <span>Program</span>
                      <input value={profile.program} maxLength={120} onChange={(e) => set("program", e.target.value)} />
                    </label>
                    <label className="pf-field-row">
                      <span>Expected graduation</span>
                      <input type="month" value={profile.expectedGraduation} onChange={(e) => set("expectedGraduation", e.target.value)} />
                    </label>
                  </>
                )}
                <label className="pf-field-row">
                  <span>Country</span>
                  <input value={profile.country} maxLength={60} onChange={(e) => set("country", e.target.value)} autoComplete="country-name" />
                </label>
                <label className="pf-field-row">
                  <span>City</span>
                  <input value={profile.city} maxLength={80} onChange={(e) => set("city", e.target.value)} />
                </label>
              </div>
              <label className="pf-field-row">
                <span>Short bio</span>
                <textarea value={profile.bio} maxLength={1200} rows={3} onChange={(e) => set("bio", e.target.value)} />
              </label>
              <label className="pf-field-row">
                <span>Portfolio address *</span>
                <span className="pf-addr">
                  <span>fockis.com/portfolio/</span>
                  <input value={username} maxLength={30} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} aria-describedby="pf-addr-state" spellCheck={false} />
                </span>
                <span id="pf-addr-state" className={check.available ? "pf-ok" : "pf-muted"} aria-live="polite">
                  {check.checking ? (
                    <>
                      <Loader2 size={14} className="pf-spin" aria-hidden="true" /> Checking…
                    </>
                  ) : check.available ? (
                    <>
                      <Check size={14} aria-hidden="true" /> Available
                    </>
                  ) : (
                    check.reason ?? "Letters, numbers and hyphens, 3–30 characters."
                  )}
                </span>
              </label>
            </>
          )}

          {step === 2 && (
            <>
              <h2>Choose a template</h2>
              <p className="pf-muted">You can change templates later — your content stays.</p>
              <div className="pf-tplgrid" role="radiogroup" aria-label="Template">
                {templates.map((t) => (
                  <button key={t.key} type="button" role="radio" aria-checked={templateKey === t.key} className={`pf-tplcard${templateKey === t.key ? " is-on" : ""}`} onClick={() => setTemplateKey(t.key)}>
                    <TemplateThumb accent={t.accent} />
                    <strong>{t.name}</strong>
                    <span className="pf-muted">{t.description}</span>
                    {t.isDefault && <span className="pf-tag">Default</span>}
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <h2>Add a few details (optional)</h2>
              <p className="pf-muted">You can skip these and add them in Portfolio Studio.</p>
              <fieldset className="pf-fieldset">
                <legend>Education</legend>
                <div className="pf-form2">
                  <label className="pf-field-row">
                    <span>School</span>
                    <input value={edu.school} maxLength={140} onChange={(e) => setEdu({ ...edu, school: e.target.value })} />
                  </label>
                  <label className="pf-field-row">
                    <span>Degree</span>
                    <input value={edu.degree} maxLength={120} onChange={(e) => setEdu({ ...edu, degree: e.target.value })} />
                  </label>
                  <label className="pf-field-row">
                    <span>Program</span>
                    <input value={edu.program} maxLength={120} onChange={(e) => setEdu({ ...edu, program: e.target.value })} />
                  </label>
                  <label className="pf-field-row">
                    <span>Expected graduation</span>
                    <input type="month" value={edu.expectedGraduation} onChange={(e) => setEdu({ ...edu, expectedGraduation: e.target.value })} />
                  </label>
                </div>
              </fieldset>
              <label className="pf-field-row">
                <span>Skills (comma separated)</span>
                <input value={skills} maxLength={800} placeholder="e.g. VLANs, Wireshark, Python" onChange={(e) => setSkills(e.target.value)} />
              </label>
              <fieldset className="pf-fieldset">
                <legend>A certificate</legend>
                <div className="pf-form2">
                  <label className="pf-field-row">
                    <span>Title</span>
                    <input value={cert.title} maxLength={140} onChange={(e) => setCert({ ...cert, title: e.target.value })} />
                  </label>
                  <label className="pf-field-row">
                    <span>Issuer</span>
                    <input value={cert.issuer} maxLength={120} onChange={(e) => setCert({ ...cert, issuer: e.target.value })} />
                  </label>
                  <label className="pf-field-row">
                    <span>Issue date</span>
                    <input type="month" value={cert.issueDate} onChange={(e) => setCert({ ...cert, issueDate: e.target.value })} />
                  </label>
                </div>
              </fieldset>
              {me?.prefill.teen && <p className="pf-note">Because you're under 18, your portfolio is never listed in Explore or search engines, and visitors can't message you from it.</p>}
            </>
          )}

          {error && (
            <p className="pf-error" role="alert">
              {error}
            </p>
          )}

          <div className="pf-wizard__nav">
            {step > 0 ? (
              <button type="button" className="pf-btn pf-btn--outline" onClick={() => setStep(step - 1)} disabled={busy}>
                <ArrowLeft size={16} aria-hidden="true" /> Back
              </button>
            ) : (
              <span />
            )}
            {step < 3 ? (
              <button type="button" className="pf-btn pf-btn--primary" onClick={() => setStep(step + 1)} disabled={!canNext || !me?.creationEnabled}>
                Continue <ArrowRight size={16} aria-hidden="true" />
              </button>
            ) : (
              <div className="pf-actions">
                <button type="button" className="pf-btn pf-btn--outline" onClick={() => setConfirm(true)} disabled={busy || !me?.creationEnabled}>
                  Create and publish
                </button>
                <button type="button" className="pf-btn pf-btn--primary" onClick={() => void finish(false)} disabled={busy || !me?.creationEnabled}>
                  {busy ? <Loader2 size={16} className="pf-spin" aria-hidden="true" /> : <Lock size={16} aria-hidden="true" />} Save as private draft
                </button>
              </div>
            )}
          </div>
        </div>
      </main>

      {confirm && (
        <div className="pf-modal" role="dialog" aria-modal="true" aria-labelledby="pf-pub-t" onMouseDown={(e) => e.target === e.currentTarget && !busy && setConfirm(false)}>
          <div className="pf-modal__box">
            <button type="button" className="pf-icon-btn pf-modal__x" aria-label="Close" onClick={() => setConfirm(false)} disabled={busy}>
              <X size={18} />
            </button>
            <h2 id="pf-pub-t">Publish your portfolio?</h2>
            <p>Your profile, education, certificates and skills will be visible at fockis.com/portfolio/{username}. Projects stay private until you publish each one.</p>
            <div className="pf-radio-list" role="radiogroup" aria-label="Visibility">
              <label>
                <input type="radio" name="pf-vis" checked={publishAs === "public"} onChange={() => setPublishAs("public")} />
                <span>
                  <strong>Public</strong> — anyone with the address can view it. Listing in Explore is off until you turn it on.
                </span>
              </label>
              <label>
                <input type="radio" name="pf-vis" checked={publishAs === "unlisted"} onChange={() => setPublishAs("unlisted")} />
                <span>
                  <strong>Unlisted</strong> — only people you share the link with. That isn't the same as private.
                </span>
              </label>
            </div>
            <div className="pf-actions">
              <button type="button" className="pf-btn pf-btn--outline" onClick={() => setConfirm(false)} disabled={busy}>
                Cancel
              </button>
              <button type="button" className="pf-btn pf-btn--primary" onClick={() => void finish(true)} disabled={busy}>
                {busy && <Loader2 size={16} className="pf-spin" aria-hidden="true" />} Publish
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
