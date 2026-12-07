import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BadgeCheck, LoaderCircle, ShieldCheck } from "lucide-react";

import { useFockisTranslation } from "../../../i18n/useFockisTranslation";
import { ageText, LOCALES, type AgeText } from "../../age-assurance/ageI18n";
import { ageAssuranceApi, type AgeAssuranceStatus } from "../../age-assurance/ageAssuranceApi";
import "./AgeAssurance.scss";

/** Public Child Safety Policy, which covers age and teen protections. */
export const AGE_POLICY_PATH = "/policies/child-safety";

export function useAgeAssurance() {
  const [data, setData] = useState<AgeAssuranceStatus | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      setData(await ageAssuranceApi.status());
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, setData, error, loading, reload: load };
}

export function fmtAgeDate(value: string | null | undefined, lang: keyof typeof LOCALES) {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(LOCALES[lang], { year: "numeric", month: "short", day: "numeric" });
}

/** The facts shown on the Settings card and the Age Assurance page. */
export function AgeAssuranceDetails({ data, t }: { data: AgeAssuranceStatus; t: ReturnType<typeof ageText> }) {
  const rows: { label: string; value: string; tone?: "good" | "warn" }[] = [
    { label: t("eligibility"), value: t(`elig_${data.eligibility}` as keyof AgeText), tone: data.eligibility === "eligible" ? "good" : "warn" },
    { label: t("ageGroup"), value: t(`group_${data.ageGroup}` as keyof AgeText) },
    { label: t("minAge"), value: String(data.minimumAge) },
    { label: t("dobOnRecord"), value: data.maskedDateOfBirth || t("dobNone") },
    { label: t("method"), value: t(`method_${data.method}` as keyof AgeText) },
    { label: t("status"), value: t(`status_${data.status}` as keyof AgeText), tone: data.independentlyVerified ? "good" : undefined },
  ];
  if (data.ageGroup === "teen") rows.push({ label: t("supervision"), value: data.supervision?.status === "active" ? t("supervisionActive") : t("supervisionNone") });
  return (
    <>
      <dl className="fk-age__facts">
        {rows.map((r) => (
          <div key={r.label} className={r.tone ? `is-${r.tone}` : undefined}>
            <dt>{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
      <div className="fk-age__protections">
        <strong>{t("protections")}</strong>
        {data.protections.length ? (
          <ul>
            {data.protections.map((p) => (
              <li key={p}>
                <BadgeCheck size={16} aria-hidden="true" /> {t(`prot_${p}` as keyof AgeText)}
              </li>
            ))}
          </ul>
        ) : (
          <p>{t("protectionsNone")}</p>
        )}
      </div>
    </>
  );
}

/** Settings → Age Assurance card (right after Account information). */
export default function AgeAssuranceCard({ idPrefix }: { idPrefix: string }) {
  const navigate = useNavigate();
  const { language } = useFockisTranslation();
  const t = ageText(language);
  const { data, error, loading, reload } = useAgeAssurance();

  return (
    <section className="fk-account-settings__card fk-age" aria-labelledby={`${idPrefix}-age-title`} id="age-assurance">
      <div className="fk-account-settings__card-heading">
        <span className="fk-account-settings__icon fk-account-settings__icon--blue" aria-hidden="true">
          <ShieldCheck size={22} />
        </span>
        <div>
          <h2 id={`${idPrefix}-age-title`}>{t("cardTitle")}</h2>
          <p>{t("cardText")}</p>
        </div>
      </div>

      {loading && !data ? (
        <p className="fk-age__muted" role="status">
          <LoaderCircle size={16} className="fk-account-settings__spinner" aria-hidden="true" /> {t("loading")}
        </p>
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

      <div className="fk-account-settings__actions fk-age__actions">
        <button type="button" className="fk-account-settings__primary" onClick={() => navigate("/settings/age-assurance")}>
          {t("manage")}
        </button>
        {data?.dateOfBirthOnRecord ? (
          <button type="button" className="fk-account-settings__secondary fk-age__secondary" onClick={() => navigate("/settings/age-assurance#correction")}>
            {t("requestCorrection")}
          </button>
        ) : null}
        <a className="fk-account-settings__secondary fk-age__secondary" href={AGE_POLICY_PATH}>
          {t("readPolicy")}
        </a>
      </div>
    </section>
  );
}
