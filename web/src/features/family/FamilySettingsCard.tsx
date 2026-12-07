import { useNavigate } from "react-router-dom";
import { Bell, ChartColumn, CheckCircle2, ChevronRight, LoaderCircle, Lock, UserPlus, Users } from "lucide-react";

import { featureLabel, useFamilyMe, useFamilyText } from "./familyShared";
import "./Family.scss";

/**
 * Settings → Family & Parental Management (right after Age Assurance).
 * Always shown — the content depends on the account: an adult who hasn't set
 * it up, a guardian (real counts), or a supervised teen. All entry points go
 * to the same Family Center (/settings/family).
 */
export default function FamilySettingsCard({ idPrefix }: { idPrefix: string }) {
  const navigate = useNavigate();
  const { t } = useFamilyText();
  const { data, error, loading, reload } = useFamilyMe();
  const titleId = `${idPrefix}-family-title`;
  const teen = data?.role === "teen";

  const shortcuts = [
    { icon: Users, label: t("sc_supervised"), to: "/settings/family/children" },
    { icon: Lock, label: t("sc_restrictions"), to: "/settings/family/restrictions" },
    { icon: CheckCircle2, label: t("sc_approvals"), to: "/settings/family/approvals" },
    { icon: ChartColumn, label: t("sc_activity"), to: "/settings/family/activity" },
    { icon: Bell, label: t("sc_alerts"), to: "/settings/family/activity" },
  ];

  return (
    <section className="fk-account-settings__card fk-fam-card" aria-labelledby={titleId} id="family">
      <div className="fk-account-settings__card-heading">
        <span className="fk-account-settings__icon fk-account-settings__icon--blue" aria-hidden="true">
          <Users size={22} />
        </span>
        <div>
          <h2 id={titleId}>{teen ? t("teenTitle") : t("brandFamily")}</h2>
          <p>{t("cardText")}</p>
        </div>
      </div>

      {loading && !data ? (
        <p className="fk-fam-muted" role="status">
          <LoaderCircle size={16} className="fk-account-settings__spinner" aria-hidden="true" /> {t("loading")}
        </p>
      ) : error && !data ? (
        <p className="fk-fam-error" role="alert">
          {t("loadError")}{" "}
          <button type="button" className="fk-fam-link" onClick={() => void reload()}>
            {t("retry")}
          </button>
        </p>
      ) : data?.role === "guardian" && data.counts ? (
        <>
          <p className="fk-fam-card__status">
            <CheckCircle2 size={16} aria-hidden="true" /> {t("guardianActive")}
          </p>
          <dl className="fk-fam-counts">
            <div>
              <dt>{t("cnt_supervised")}</dt>
              <dd>{data.counts.supervised}</dd>
            </div>
            <div>
              <dt>{t("cnt_invites")}</dt>
              <dd>{data.counts.pendingInvitations}</dd>
            </div>
            <div>
              <dt>{t("cnt_approvals")}</dt>
              <dd>{data.counts.pendingApprovals}</dd>
            </div>
            <div className={data.counts.alerts ? "is-warn" : undefined}>
              <dt>{t("cnt_alerts")}</dt>
              <dd>{data.counts.alerts + data.counts.incoming}</dd>
            </div>
          </dl>
          <div className="fk-account-settings__actions">
            <button type="button" className="fk-account-settings__primary" onClick={() => navigate("/settings/family")}>
              {t("openCenter")}
            </button>
            <button type="button" className="fk-account-settings__secondary fk-fam-secondary" onClick={() => navigate("/settings/family/add")}>
              <UserPlus size={16} aria-hidden="true" /> {t("addTeen")}
            </button>
          </div>
        </>
      ) : teen && data?.teen ? (
        <>
          <ul className="fk-fam-facts">
            <li>{data.teen.guardians.length ? t("teenActive", { names: data.teen.guardians.map((g) => g.name || g.username).join(", ") }) : t("teenNone")}</li>
            {data.teen.supervised && (
              <li>
                {t("teenRestricted", { n: Object.values(data.teen.access).filter((s) => s === "restricted" || s === "requires_approval").length })}
                {Object.entries(data.teen.access)
                  .filter(([, s]) => s === "restricted" || s === "requires_approval")
                  .slice(0, 3)
                  .map(([f]) => ` · ${featureLabel(t, f)}`)
                  .join("")}
              </li>
            )}
            {data.teen.pendingRequests > 0 && <li>{t("teenPending", { n: data.teen.pendingRequests })}</li>}
            {data.teen.invitations.length > 0 && <li className="is-warn">{t("teenInvites", { n: data.teen.invitations.length })}</li>}
          </ul>
          <div className="fk-account-settings__actions">
            <button type="button" className="fk-account-settings__primary" onClick={() => navigate("/settings/family")}>
              {t("viewSupervision")}
            </button>
          </div>
        </>
      ) : data?.role === "adult" ? (
        <>
          <div className="fk-fam-card__promo">
            <strong>{t("adultTitle")}</strong>
            <span>{t("adultText")}</span>
            {data.incoming ? <span className="fk-fam-card__note">{t("incomingNote")}</span> : null}
          </div>
          <div className="fk-account-settings__actions">
            <button type="button" className="fk-account-settings__primary" onClick={() => navigate("/settings/family")}>
              {t("setUp")}
            </button>
            <button type="button" className="fk-account-settings__secondary fk-fam-secondary" onClick={() => navigate("/family?from=settings")}>
              {t("learnMore")}
            </button>
          </div>
        </>
      ) : data?.role === "unknown" ? (
        <>
          <p className="fk-fam-muted">{t("unknownAge")}</p>
          <div className="fk-account-settings__actions">
            <button type="button" className="fk-account-settings__primary" onClick={() => navigate("/settings/age-assurance")}>
              {t("addDob")}
            </button>
            <button type="button" className="fk-account-settings__secondary fk-fam-secondary" onClick={() => navigate("/family?from=settings")}>
              {t("learnMore")}
            </button>
          </div>
        </>
      ) : data ? (
        <p className="fk-fam-muted">{t("notEligible")}</p>
      ) : null}

      {!teen && (data?.role === "guardian" || data?.role === "adult") && (
        <nav className="fk-fam-shortcuts" aria-label={t("brandFamily")}>
          {shortcuts.map(({ icon: Icon, label, to }) => (
            <button key={label} type="button" onClick={() => navigate(data.role === "guardian" ? to : "/settings/family")}>
              <Icon size={17} aria-hidden="true" />
              <span>{label}</span>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          ))}
        </nav>
      )}
    </section>
  );
}
