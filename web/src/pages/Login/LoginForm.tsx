import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Users } from "lucide-react";

import { t } from "../../i18n";
import LanguageSelector from "../../i18n/components/LanguageSelector";
import { useFamilyText } from "../../features/family/familyShared";
import type { FamilyText } from "../../features/family/familyI18n";
import { safeReturnTo, withReturnTo } from "../../utils/returnTo";
import AccountRecoveryRequest from "./AccountRecoveryRequest";
import { socialStartUrl, type SocialProvider } from "./loginApi";
import { IconEye, IconEyeOff, IconLock, IconMail } from "./LoginIcons";
import type { AuthResponse, MfaMode, VerificationState } from "./loginTypes";
import LoginVerification from "./LoginVerification";
import MfaVerification from "./MfaVerification";

type Props = {
  mfaMode: MfaMode;
  email: string;
  password: string;
  showPassword: boolean;
  loading: boolean;
  mfaCode: string;
  qrCode: string;
  mfaSecret: string;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onTogglePassword: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCodeChange: (value: string) => void;
  onConfirmSetup: () => void;
  onVerify: () => void;
  onSwitchToSetup: () => void;
  verification?: VerificationState | null;
  onVerified?: (data: AuthResponse) => Promise<void>;
  onCancelVerification?: () => void;
  showRecovery?: boolean;
  onShowRecovery?: (show: boolean) => void;
  socialProviders?: SocialProvider[];
  socialError?: { reason: string; provider: string } | null;
  socialBusy?: boolean;
};

const PROVIDER_NAME: Record<string, string> = { apple: "Apple", google: "Google", microsoft: "Microsoft" };

function ProviderLogo({ p }: { p: SocialProvider }) {
  if (p === "google")
    return (
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z" />
        <path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9h-4v3.1A12 12 0 0 0 12 24z" />
        <path fill="#FBBC05" d="M5.4 14.4a7.2 7.2 0 0 1 0-4.7V6.6h-4a12 12 0 0 0 0 10.8z" />
        <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8z" />
      </svg>
    );
  if (p === "microsoft")
    return (
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path fill="#F25022" d="M1 1h10.5v10.5H1z" />
        <path fill="#7FBA00" d="M12.5 1H23v10.5H12.5z" />
        <path fill="#00A4EF" d="M1 12.5h10.5V23H1z" />
        <path fill="#FFB900" d="M12.5 12.5H23V23H12.5z" />
      </svg>
    );
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
      <path d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.8 1.3 10.3.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9 0 0-2.7-1-2.7-4.2zM13.9 4.9c.7-.9 1.2-2 1-3.2-1 0-2.3.7-3 1.6-.7.8-1.2 2-1.1 3.1 1.2.1 2.3-.6 3.1-1.5z" />
    </svg>
  );
}

export default function LoginForm(props: Props) {
  const {
    mfaMode,
    email,
    password,
    showPassword,
    loading,
    onEmailChange,
    onPasswordChange,
    onTogglePassword,
    onSubmit,
    verification,
    onVerified,
    onCancelVerification,
    showRecovery,
    onShowRecovery,
    socialProviders = [],
    socialError,
    socialBusy,
  } = props;
  const { t: ft } = useFamilyText();
  const providerName = PROVIDER_NAME[socialError?.provider ?? ""] ?? "";
  const socialMessage = socialError ? ft(`so_err_${socialError.reason}` as keyof FamilyText, { provider: providerName || "Apple / Google / Microsoft" }) : "";
  const knownReason = socialError && ["cancelled", "expired", "provider_error", "unavailable", "account_exists", "email_unverified", "disabled"].includes(socialError.reason);

  return (
    <section className="fk-si-main">
      <div className="fk-si-lang">
        <LanguageSelector />
      </div>

      <div className="fk-si-card">
        <header className="fk-si-card__head">
          <img className="fk-si-card__logo" src="/brand/fockis-icon-96.png" alt="" width={40} height={40} />
          <h2>
            {ft("si_title")} <span>Fockis</span>
          </h2>
          <p>{ft("si_sub")}</p>
        </header>

        {(socialBusy || socialError) && (
          <p className={`fk-si-notice${socialError ? " is-error" : ""}`} role={socialError ? "alert" : "status"}>
            {socialBusy ? ft("so_signingIn") : knownReason ? socialMessage : ft("so_err_provider_error")}
          </p>
        )}

        {verification && onVerified && onCancelVerification ? (
          <LoginVerification verification={verification} onVerified={onVerified} onCancel={onCancelVerification} />
        ) : showRecovery && onShowRecovery ? (
          <AccountRecoveryRequest initialEmail={email} onBack={() => onShowRecovery(false)} />
        ) : mfaMode === "login" ? (
          <form onSubmit={onSubmit} noValidate={false}>
            <div className="field">
              <label htmlFor="email">{t("login.email")}</label>
              <div className="input-shell">
                <span className="input-shell__icon">
                  <IconMail />
                </span>
                <input
                  id="email"
                  type="email"
                  inputMode="email"
                  placeholder={t("login.emailPlaceholder")}
                  value={email}
                  onChange={(e) => onEmailChange(e.target.value)}
                  autoComplete="username"
                  disabled={loading}
                  required
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="password">{t("login.password")}</label>
              <div className="input-shell">
                <span className="input-shell__icon">
                  <IconLock />
                </span>
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder={t("login.passwordPlaceholder")}
                  value={password}
                  onChange={(e) => onPasswordChange(e.target.value)}
                  autoComplete="current-password"
                  disabled={loading}
                  required
                />
                <button
                  type="button"
                  className="toggle-visibility"
                  aria-label={showPassword ? t("login.hidePassword") : t("login.showPassword")}
                  aria-pressed={showPassword}
                  onClick={onTogglePassword}
                  disabled={loading}
                >
                  {showPassword ? <IconEyeOff /> : <IconEye />}
                </button>
              </div>
            </div>

            <div className="fk-si-recovery">
              <Link to="/forgot-password" className="forgot-password-link">
                {t("login.forgotPassword")}
              </Link>
              {onShowRecovery && (
                <>
                  <span aria-hidden="true">|</span>
                  <button type="button" className="forgot-password-link" onClick={() => onShowRecovery(true)}>
                    {ft("si_recovery")}
                  </button>
                </>
              )}
            </div>

            <button type="submit" className={`btn-primary${loading ? " is-loading" : ""}`} disabled={loading || socialBusy}>
              <span className="spinner" />
              <svg className="btn-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3" />
              </svg>
              <span className="btn-label">{t("login.signIn")}</span>
              <span className="loading-label">{t("login.signingIn")}</span>
            </button>

            {socialProviders.length > 0 && (
              <>
                <div className="fk-si-or">
                  <span>{ft("si_or")}</span>
                </div>
                <div className="fk-si-social" data-count={socialProviders.length}>
                  {socialProviders.map((p) => (
                    <a
                      key={p}
                      className={`fk-si-social__btn fk-si-social__btn--${p}`}
                      href={socialStartUrl(p, safeReturnTo())}
                      aria-label={ft("so_continue", { provider: PROVIDER_NAME[p] })}
                    >
                      <ProviderLogo p={p} />
                      <span>{PROVIDER_NAME[p]}</span>
                    </a>
                  ))}
                </div>
              </>
            )}
          </form>
        ) : (
          <MfaVerification
            mfaMode={mfaMode}
            loading={loading}
            mfaCode={props.mfaCode}
            qrCode={props.qrCode}
            mfaSecret={props.mfaSecret}
            onCodeChange={props.onCodeChange}
            onConfirmSetup={props.onConfirmSetup}
            onVerify={props.onVerify}
            onSwitchToSetup={props.onSwitchToSetup}
          />
        )}

        <p className="create-account">
          {t("login.noAccount")} <Link to={withReturnTo("/register")}>{t("login.register")}</Link>
        </p>

        <Link className="fk-si-family" to="/family?from=login">
          <span className="fk-si-family__icon" aria-hidden="true">
            <Users size={30} />
          </span>
          <span className="fk-si-family__text">
            <strong>{ft("si_familyTitle")}</strong>
            <span>{ft("si_familyText")}</span>
          </span>
          <ChevronRight size={22} aria-hidden="true" />
        </Link>
      </div>

      <nav className="fk-si-policies" aria-label={ft("si_policies")}>
        <Link to="/policies/terms">{ft("si_terms")}</Link>
        <Link to="/policies/privacy">{ft("si_privacy")}</Link>
        <Link to="/policies/child-safety">{ft("si_childSafety")}</Link>
        <Link to="/help">{ft("pf_navHelp")}</Link>
      </nav>
    </section>
  );
}
