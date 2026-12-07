import { useEffect, useRef, useState } from "react";
import { ChevronDown, FileText, ShieldCheck, X } from "lucide-react";

import { ageText, LOCALES } from "../../age-assurance/ageI18n";
import type { FockisLanguage } from "../../../i18n/language";
import { policyCenterApi, type PublicPolicy, type PublicPolicyDetail } from "../api/policyCenterApi";
import "./PolicyReviewModal.scss";

type Props = {
  open: boolean;
  language: FockisLanguage;
  policies: PublicPolicy[];
  loading: boolean;
  error: string;
  onRetry: () => void;
  onCancel: () => void;
  /** Without it the dialog is read-only (Close only). */
  onAccept?: (policies: PublicPolicy[]) => void;
};

/**
 * The published policies, from the Policy & Compliance system, in one
 * dialog. Sign-up uses it to collect acceptance; the text of each policy is
 * loaded when it is opened.
 */
export default function PolicyReviewModal({ open, language, policies, loading, error, onRetry, onCancel, onAccept }: Props) {
  const t = ageText(language);
  const [openSlug, setOpenSlug] = useState("");
  const [details, setDetails] = useState<Record<string, PublicPolicyDetail | "error" | "loading">>({});
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [open, onCancel]);

  if (!open) return null;

  const date = (v: string | null) => {
    if (!v) return "";
    const d = new Date(v.length === 10 ? `${v}T12:00:00Z` : v);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(LOCALES[language], { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
  };

  async function toggle(slug: string) {
    if (openSlug === slug) return setOpenSlug("");
    setOpenSlug(slug);
    if (details[slug] && details[slug] !== "error") return;
    setDetails((d) => ({ ...d, [slug]: "loading" }));
    try {
      const doc = await policyCenterApi.publicPolicy(slug);
      setDetails((d) => ({ ...d, [slug]: doc }));
    } catch {
      setDetails((d) => ({ ...d, [slug]: "error" }));
    }
  }

  return (
    <div className="fk-prm" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="fk-prm__dialog" role="dialog" aria-modal="true" aria-labelledby="fk-prm-title" tabIndex={-1} ref={dialog}>
        <header className="fk-prm__head">
          <span className="fk-prm__icon" aria-hidden="true">
            <ShieldCheck size={24} />
          </span>
          <div>
            <h2 id="fk-prm-title">{t("modalTitle")}</h2>
            <p>{t("modalIntro")}</p>
          </div>
          <button type="button" className="fk-prm__close" onClick={onCancel} aria-label={t("close")}>
            <X size={20} />
          </button>
        </header>

        <div className="fk-prm__body">
          {loading ? (
            <p className="fk-prm__state" role="status">{t("loading")}</p>
          ) : error ? (
            <div className="fk-prm__state fk-prm__state--error" role="alert">
              <p>{error}</p>
              <button type="button" className="fk-prm__btn" onClick={onRetry}>{t("retry")}</button>
            </div>
          ) : !policies.length ? (
            <p className="fk-prm__state">{t("noPolicies")}</p>
          ) : (
            <ul className="fk-prm__list">
              {policies.map((p) => {
                const isOpen = openSlug === p.slug;
                const d = details[p.slug];
                return (
                  <li key={p.slug} className={`fk-prm__item${isOpen ? " is-open" : ""}`}>
                    <button type="button" className="fk-prm__row" aria-expanded={isOpen} aria-controls={`fk-prm-${p.slug}`} onClick={() => void toggle(p.slug)}>
                      <FileText size={20} aria-hidden="true" />
                      <span className="fk-prm__row-text">
                        <strong>{p.title}</strong>
                        <span>
                          {t("version", { v: p.version })}
                          {p.effectiveDate ? ` · ${t("effective", { date: date(p.effectiveDate) })}` : ""}
                        </span>
                      </span>
                      <span className="fk-prm__row-action">{isOpen ? t("hide") : t("open")}</span>
                      <ChevronDown size={18} aria-hidden="true" className="fk-prm__chev" />
                    </button>
                    {isOpen ? (
                      <div className="fk-prm__doc" id={`fk-prm-${p.slug}`}>
                        {d === "loading" || !d ? (
                          <p className="fk-prm__state" role="status">{t("loading")}</p>
                        ) : d === "error" ? (
                          <p className="fk-prm__state fk-prm__state--error" role="alert">{t("policiesLoadError")}</p>
                        ) : (
                          <>
                            {d.description ? <p className="fk-prm__lead">{d.description}</p> : null}
                            {d.sections.map((s, i) => (
                              <section key={i}>
                                {s.heading ? <h3>{s.heading}</h3> : null}
                                {String(s.body ?? "")
                                  .split(/\n+/)
                                  .filter(Boolean)
                                  .map((para, j) => (
                                    <p key={j}>{para}</p>
                                  ))}
                              </section>
                            ))}
                            <a className="fk-prm__full" href={`/policies/${encodeURIComponent(p.slug)}`} target="_blank" rel="noreferrer">
                              /policies/{p.slug}
                            </a>
                          </>
                        )}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <footer className="fk-prm__foot">
          <button type="button" className="fk-prm__btn" onClick={onCancel}>
            {onAccept ? t("cancel") : t("close")}
          </button>
          {onAccept ? (
            <button type="button" className="fk-prm__btn fk-prm__btn--primary" disabled={loading || Boolean(error)} onClick={() => onAccept(policies)}>
              {t("acceptContinue")}
            </button>
          ) : null}
        </footer>
      </div>
    </div>
  );
}
