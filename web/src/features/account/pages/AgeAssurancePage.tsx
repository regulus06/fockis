import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, CalendarClock, Info, Menu, ShieldCheck } from "lucide-react";

import FockisSidebar from "../../../components/fockis/FockisSidebar/FockisSidebar";
import FockisTopBar from "../../../components/fockis/FockisTopBar";
import { useFockisTheme } from "../../../context/ThemeContext";
import { useFockisTranslation } from "../../../i18n/useFockisTranslation";
import { ageText } from "../../age-assurance/ageI18n";
import { ageAssuranceApi } from "../../age-assurance/ageAssuranceApi";
import { checkAge } from "../../age-assurance/ageRules";
import { AGE_POLICY_PATH, AgeAssuranceDetails, fmtAgeDate, useAgeAssurance } from "../components/AgeAssuranceCard";
import "./AccountSettingsPage.scss";
import "../components/AgeAssurance.scss";

function errorText(error: unknown, fallback: string) {
  const r = (error as { response?: { data?: { message?: unknown } } })?.response;
  if (!r) return fallback;
  const m = r.data?.message;
  return Array.isArray(m) ? String(m[0] ?? fallback) : typeof m === "string" && m.trim() ? m : fallback;
}

/**
 * Settings → Age Assurance (/settings/age-assurance). Shows how the age on
 * the account was recorded. A missing date of birth can be added once; a
 * change to a recorded one is sent to Fockis for review.
 */
export default function AgeAssurancePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { theme, toggleTheme } = useFockisTheme();
  const { language } = useFockisTranslation();
  const t = ageText(language);
  const { data, setData, error, loading, reload } = useAgeAssurance();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [dob, setDob] = useState("");
  const [reason, setReason] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (location.hash === "#correction" && data) document.getElementById("correction")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [location.hash, data]);

  const today = new Date().toISOString().slice(0, 10);
  const check = checkAge(dob, "");
  const dobError = dob && !check.valid ? { missing: t("dobMissing"), invalid: t("dobInvalid"), future: t("dobFuture"), implausible: t("dobImplausible") }[check.reason] : "";

  async function addDob(e: FormEvent) {
    e.preventDefault();
    if (!check.valid || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      setData(await ageAssuranceApi.addDateOfBirth(dob));
      setDob("");
      setNotice({ kind: "success", text: t("addSaved") });
    } catch (err) {
      setNotice({ kind: "error", text: errorText(err, t("failed")) });
    } finally {
      setBusy(false);
    }
  }

  async function requestCorrection(e: FormEvent) {
    e.preventDefault();
    if (!check.valid || reason.trim().length < 10 || !password || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      setData(await ageAssuranceApi.requestCorrection({ dateOfBirth: dob, reason: reason.trim(), currentPassword: password }));
      setDob("");
      setReason("");
      setNotice({ kind: "success", text: t("sent") });
    } catch (err) {
      setNotice({ kind: "error", text: errorText(err, t("failed")) });
    } finally {
      setPassword("");
      setBusy(false);
    }
  }

  return (
    <div className="fk-account-shell">
      {mobileNavOpen && <button type="button" className="fk-account-shell__backdrop" onClick={() => setMobileNavOpen(false)} aria-label={t("close")} />}
      <FockisSidebar mobileOpen={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />
      <div className="fk-account-shell__main">
        <div className="fk-account-shell__topbar">
          <button type="button" className="fk-account-shell__menu" onClick={() => setMobileNavOpen(true)} aria-label="Menu" aria-expanded={mobileNavOpen}>
            <Menu size={22} />
          </button>
          <FockisTopBar showPlaylists={false} onHomeClick={() => navigate("/fockis-preview")} onFriendsClick={() => navigate("/friends")} onMessagesClick={() => navigate("/messages")} onToggleTheme={toggleTheme} theme={theme} />
        </div>

        <main className="fk-account-settings fk-age-page">
          <Link className="fk-age-page__back" to="/settings">
            <ArrowLeft size={18} aria-hidden="true" /> {t("backToSettings")}
          </Link>
          <header className="fk-account-settings__header">
            <h1>{t("pageTitle")}</h1>
            <p>{t("pageSub")}</p>
          </header>

          {notice ? (
            <div className={`fk-account-settings__notice fk-account-settings__notice--${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
              <span>{notice.text}</span>
            </div>
          ) : null}

          <section className="fk-account-settings__card fk-age" aria-labelledby="age-page-status">
            <div className="fk-account-settings__card-heading">
              <span className="fk-account-settings__icon fk-account-settings__icon--blue" aria-hidden="true">
                <ShieldCheck size={22} />
              </span>
              <div>
                <h2 id="age-page-status">{t("cardTitle")}</h2>
                <p>{t("cardText")}</p>
              </div>
            </div>
            {loading && !data ? (
              <p className="fk-age__muted" role="status">{t("loading")}</p>
            ) : error && !data ? (
              <p className="fk-age__error" role="alert">
                {t("loadError")}{" "}
                <button type="button" className="fk-age__link" onClick={() => void reload()}>
                  {t("retry")}
                </button>
              </p>
            ) : data ? (
              <AgeAssuranceDetails data={data} t={t} />
            ) : null}
          </section>

          {data?.canAddDateOfBirth ? (
            <section className="fk-account-settings__card fk-age" aria-labelledby="age-add">
              <div className="fk-account-settings__card-heading">
                <span className="fk-account-settings__icon fk-account-settings__icon--orange" aria-hidden="true">
                  <CalendarClock size={22} />
                </span>
                <div>
                  <h2 id="age-add">{t("addTitle")}</h2>
                  <p>{t("addText")}</p>
                </div>
              </div>
              <form className="fk-age__form" onSubmit={addDob} noValidate>
                <label htmlFor="age-add-dob">{t("dob")}</label>
                <input id="age-add-dob" type="date" value={dob} max={today} onChange={(e) => setDob(e.target.value)} disabled={busy} aria-invalid={Boolean(dobError)} />
                {dobError ? <p className="fk-age__error">{dobError}</p> : null}
                <p className="fk-age__muted">{t("selfDeclared")}</p>
                <div className="fk-account-settings__actions">
                  <button type="submit" className="fk-account-settings__primary" disabled={busy || !check.valid}>
                    {t("addSave")}
                  </button>
                </div>
              </form>
            </section>
          ) : null}

          {data?.dateOfBirthOnRecord ? (
            <section className="fk-account-settings__card fk-age" aria-labelledby="age-correction" id="correction">
              <div className="fk-account-settings__card-heading">
                <span className="fk-account-settings__icon fk-account-settings__icon--orange" aria-hidden="true">
                  <CalendarClock size={22} />
                </span>
                <div>
                  <h2 id="age-correction">{t("correctionTitle")}</h2>
                  <p>{t("correctionText")}</p>
                </div>
              </div>
              {data.lastCorrection ? (
                <p className={data.lastCorrection.status === "completed" ? "fk-age__ok" : "fk-age__muted"}>
                  {data.lastCorrection.status === "completed" ? t("lastCompleted", { number: data.lastCorrection.number }) : t("lastRejected", { number: data.lastCorrection.number, response: data.lastCorrection.response })}
                </p>
              ) : null}
              {data.pendingCorrection ? (
                <p className="fk-age__pending" role="status">
                  {t("pending", { number: data.pendingCorrection.number, date: fmtAgeDate(data.pendingCorrection.createdAt, language) })}
                </p>
              ) : (
                <form className="fk-age__form" onSubmit={requestCorrection} noValidate>
                  <label htmlFor="age-fix-dob">{t("newDob")}</label>
                  <input id="age-fix-dob" type="date" value={dob} max={today} onChange={(e) => setDob(e.target.value)} disabled={busy} aria-invalid={Boolean(dobError)} />
                  {dobError ? <p className="fk-age__error">{dobError}</p> : null}
                  <label htmlFor="age-fix-reason">{t("reason")}</label>
                  <textarea id="age-fix-reason" rows={3} maxLength={1000} placeholder={t("reasonPh")} value={reason} onChange={(e) => setReason(e.target.value)} disabled={busy} />
                  {reason && reason.trim().length < 10 ? <p className="fk-age__muted">{t("reasonShort")}</p> : null}
                  <label htmlFor="age-fix-password">{t("currentPassword")}</label>
                  <input id="age-fix-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} />
                  <div className="fk-account-settings__actions">
                    <button type="submit" className="fk-account-settings__primary" disabled={busy || !check.valid || reason.trim().length < 10 || !password}>
                      {t("sendForReview")}
                    </button>
                  </div>
                </form>
              )}
            </section>
          ) : null}

          <section className="fk-account-settings__card fk-age" aria-labelledby="age-how">
            <div className="fk-account-settings__card-heading">
              <span className="fk-account-settings__icon fk-account-settings__icon--blue" aria-hidden="true">
                <Info size={22} />
              </span>
              <div>
                <h2 id="age-how">{t("howTitle")}</h2>
                <p>{t("howText", { min: data?.minimumAge ?? 13 })}</p>
              </div>
            </div>
            <div className="fk-account-settings__actions">
              <a className="fk-account-settings__secondary fk-age__secondary" href={AGE_POLICY_PATH}>
                {t("readPolicy")}
              </a>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
