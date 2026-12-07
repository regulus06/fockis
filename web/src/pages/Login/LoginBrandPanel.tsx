import { t } from "../../i18n";
import { useFamilyText } from "../../features/family/familyShared";
import { IconBriefcase, IconBuilding, IconCap, IconStore, IconUsers } from "./LoginIcons";

/** Left panel: brand, welcome, platform shortcuts and promises. Decorative art is hidden on small screens. */
export default function LoginBrandPanel() {
  const { t: ft } = useFamilyText();
  const shortcuts = [
    { icon: IconUsers, label: t("login.social") },
    { icon: IconStore, label: t("login.marketplace") },
    { icon: IconBuilding, label: t("login.realEstate") },
    { icon: IconBriefcase, label: t("login.careers") },
    { icon: IconCap, label: t("login.academy") },
  ];
  return (
    <section className="fk-si-brand" aria-label="Fockis">
      <div className="fk-si-brand__logo">
        <img src="/brand/fockis-icon-96.png" srcSet="/brand/fockis-icon-96.png 1x, /brand/fockis-icon-192.png 2x" alt="" width={44} height={44} />
        <span>FOCKIS</span>
      </div>

      <div className="fk-si-brand__hero">
        <p className="fk-si-brand__eyebrow">{ft("si_eyebrow")}</p>
        <h1>{ft("si_welcome")}</h1>
        <p className="fk-si-brand__desc">{ft("si_desc")}</p>
      </div>

      <DevicesArt />

      <ul className="fk-si-brand__tiles">
        {shortcuts.map(({ icon: Icon, label }) => (
          <li key={label}>
            <Icon />
            <span>{label}</span>
          </li>
        ))}
      </ul>

      <ul className="fk-si-brand__promises">
        <li>
          <ShieldIcon /> {ft("si_secure")}
        </li>
        <li>
          <BoltIcon /> {ft("si_simple")}
        </li>
        <li>
          <DevicesIcon /> {ft("si_everywhere")}
        </li>
      </ul>
    </section>
  );
}

const ShieldIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="#FFBE19" strokeWidth="1.8" strokeLinejoin="round">
    <path d="M12 3l8 3v6c0 5-3.4 8.3-8 9.8C7.4 20.3 4 17 4 12V6z" fill="rgba(255,190,25,.18)" />
    <path d="M8.5 12l2.5 2.5 4.5-5" strokeLinecap="round" />
  </svg>
);
const BoltIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="#FFBE19" strokeWidth="1.8" strokeLinejoin="round">
    <path d="M13 2L4 14h7l-1 8 9-12h-7z" />
  </svg>
);
const DevicesIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="#FFBE19" strokeWidth="1.8" strokeLinejoin="round">
    <rect x="2" y="5" width="15" height="10" rx="1.5" />
    <path d="M6 19h7M9.5 15v4" strokeLinecap="round" />
    <rect x="17" y="9" width="5" height="10" rx="1.2" />
  </svg>
);

/** Illustration of the Fockis app on a laptop and two phones (brand mark only, no invented content). */
function DevicesArt() {
  return (
    <svg className="fk-si-brand__art" viewBox="0 0 420 220" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="siScreen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0c3a7a" />
          <stop offset="1" stopColor="#06244f" />
        </linearGradient>
        <radialGradient id="siGlow" cx="0.5" cy="0.9" r="0.6">
          <stop offset="0" stopColor="#2f7bff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#2f7bff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="210" cy="200" rx="200" ry="26" fill="url(#siGlow)" />
      <rect x="110" y="34" width="200" height="132" rx="10" fill="#0b1630" stroke="#3a5d97" strokeWidth="3" />
      <rect x="120" y="44" width="180" height="112" rx="4" fill="url(#siScreen)" />
      <rect x="120" y="44" width="180" height="12" fill="#09204a" />
      <circle cx="128" cy="50" r="2.5" fill="#FFBE19" />
      <rect x="187" y="76" width="46" height="46" rx="11" fill="#0057FF" />
      <path d="M201 86h20v7h-13v5h11v7h-11v9h-7z" fill="#FFBE19" />
      <rect x="176" y="130" width="68" height="9" rx="4.5" fill="#FFBE19" />
      <path d="M92 166h236l14 14H78z" fill="#a9b8d6" />
      <rect x="40" y="74" width="64" height="122" rx="12" fill="#0b1630" stroke="#3a5d97" strokeWidth="3" />
      <rect x="47" y="84" width="50" height="102" rx="6" fill="url(#siScreen)" />
      <rect x="59" y="110" width="26" height="26" rx="7" fill="#0057FF" />
      <rect x="55" y="146" width="34" height="5" rx="2.5" fill="#5f87c9" />
      <rect x="55" y="156" width="26" height="5" rx="2.5" fill="#5f87c9" />
      <rect x="316" y="82" width="64" height="122" rx="12" fill="#0b1630" stroke="#3a5d97" strokeWidth="3" />
      <rect x="323" y="92" width="50" height="102" rx="6" fill="url(#siScreen)" />
      <rect x="335" y="118" width="26" height="26" rx="7" fill="#0057FF" />
      <rect x="331" y="154" width="34" height="5" rx="2.5" fill="#5f87c9" />
      <rect x="331" y="164" width="22" height="5" rx="2.5" fill="#FFBE19" />
    </svg>
  );
}
