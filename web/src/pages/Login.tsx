import "../styles/SignIn.scss";
import LoginBrandPanel from "./Login/LoginBrandPanel";
import LoginForm from "./Login/LoginForm";
import { useLoginController } from "./Login/useLoginController";

/** Sign In: navy brand panel + sign-in card (desktop), compact header + card (tablet/phone). */
export default function Login() {
  const login = useLoginController();

  return (
    <div className="fk-si">
      <LoginBrandPanel />

      <LoginForm
        mfaMode={login.mfaMode}
        email={login.email}
        password={login.password}
        showPassword={login.showPassword}
        loading={login.loading}
        mfaCode={login.mfaCode}
        qrCode={login.qrCode}
        mfaSecret={login.mfaSecret}
        onEmailChange={login.setEmail}
        onPasswordChange={login.setPassword}
        onTogglePassword={() =>
          login.setShowPassword((value) => !value)
        }
        onSubmit={login.submit}
        onCodeChange={login.handleMfaCodeChange}
        onConfirmSetup={login.confirmMfaSetup}
        onVerify={login.verifyMfaLogin}
        onSwitchToSetup={login.switchToMfaSetup}
        verification={login.verification}
        onVerified={login.handleLoginData}
        onCancelVerification={login.cancelVerification}
        showRecovery={login.showRecovery}
        onShowRecovery={login.setShowRecovery}
        socialProviders={login.socialProviders}
        socialError={login.socialError}
        socialBusy={login.socialBusy}
      />
    </div>
  );
}
