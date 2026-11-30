/**
 * Smart Check-in wording (English, French, Haitian Creole, Spanish) and
 * date / time formatting in the session's own time zone.
 */

import type { DisplaySettings, Lang } from "./checkinApi";

const T = {
  en: {
    smartCheckIn: "Smart Check-in",
    scan: "Scan to Check In",
    scanHelp: "Use your phone camera to scan the QR code.",
    members: "Members",
    submitPresence: "Submit Presence",
    visitors: "Visitors",
    registerVisit: "Register Your Visit",
    open: "Attendance is Open",
    closingSoon: "Closing soon",
    closed: "Attendance is Closed",
    upcoming: "Attendance opens soon",
    cancelled: "Session Cancelled",
    noSession: "No Active Attendance Session",
    disabled: "This screen is turned off",
    closesAt: "Closes at",
    opensAt: "Opens at",
    opensIn: "Opens in",
    next: "Next",
    poweredBy: "by Fockis Attendance",
    reconnecting: "Connection lost — reconnecting…",
    codeRefreshing: "Refreshing the code…",
    thanks: "Thank you for attending!",
  },
  fr: {
    smartCheckIn: "Enregistrement intelligent",
    scan: "Scannez pour vous enregistrer",
    scanHelp: "Utilisez l’appareil photo de votre téléphone pour scanner le code QR.",
    members: "Membres",
    submitPresence: "Confirmer ma présence",
    visitors: "Visiteurs",
    registerVisit: "Enregistrer votre visite",
    open: "Présences ouvertes",
    closingSoon: "Fermeture imminente",
    closed: "Présences fermées",
    upcoming: "Ouverture bientôt",
    cancelled: "Cette séance a été annulée",
    noSession: "Aucune séance prévue pour le moment",
    disabled: "Cet écran est désactivé",
    closesAt: "Ferme à",
    opensAt: "Ouvre à",
    opensIn: "Ouvre dans",
    next: "Prochaine",
    poweredBy: "Propulsé par Fockis Attendance",
    reconnecting: "Connexion perdue — reconnexion…",
    codeRefreshing: "Actualisation du code…",
    thanks: "Merci de votre présence !",
  },
  ht: {
    smartCheckIn: "Anrejistreman Entèlijan",
    scan: "Eskane pou anrejistre",
    scanHelp: "Sèvi ak kamera telefòn ou pou eskane kòd QR la.",
    members: "Manm",
    submitPresence: "Konfime prezans mwen",
    visitors: "Vizitè",
    registerVisit: "Anrejistre vizit ou",
    open: "Prezans louvri",
    closingSoon: "Pral fèmen talè",
    closed: "Prezans fèmen",
    upcoming: "Pral louvri talè",
    cancelled: "Sesyon sa a anile",
    noSession: "Pa gen sesyon kounye a",
    disabled: "Ekran sa a etenn",
    closesAt: "Fèmen a",
    opensAt: "Louvri a",
    opensIn: "Louvri nan",
    next: "Pwochen",
    poweredBy: "Ak Fockis Attendance",
    reconnecting: "Koneksyon an pèdi — n ap rekonekte…",
    codeRefreshing: "N ap renouvle kòd la…",
    thanks: "Mèsi paske ou te la!",
  },
  es: {
    smartCheckIn: "Registro inteligente",
    scan: "Escanea para registrarte",
    scanHelp: "Usa la cámara de tu teléfono para escanear el código QR.",
    members: "Miembros",
    submitPresence: "Confirmar asistencia",
    visitors: "Visitantes",
    registerVisit: "Registra tu visita",
    open: "Asistencia abierta",
    closingSoon: "Cierra pronto",
    closed: "Asistencia cerrada",
    upcoming: "Abre pronto",
    cancelled: "Esta sesión fue cancelada",
    noSession: "No hay ninguna sesión ahora",
    disabled: "Esta pantalla está desactivada",
    closesAt: "Cierra a las",
    opensAt: "Abre a las",
    opensIn: "Abre en",
    next: "Próxima",
    poweredBy: "Con la tecnología de Fockis Attendance",
    reconnecting: "Conexión perdida — reconectando…",
    codeRefreshing: "Actualizando el código…",
    thanks: "¡Gracias por asistir!",
  },
} as const;

export type TextKey = keyof (typeof T)["en"];
export const LANGS: { id: Lang; label: string }[] = [
  { id: "en", label: "English" },
  { id: "fr", label: "Français" },
  { id: "ht", label: "Kreyòl ayisyen" },
  { id: "es", label: "Español" },
];
const LOCALE: Record<Lang, string> = { en: "en-US", fr: "fr-FR", ht: "fr-HT", es: "es-ES" };

export function t(lang: Lang | undefined, key: TextKey): string {
  return (T[lang ?? "en"] ?? T.en)[key] ?? T.en[key];
}

/** Language of this browser, when it is one of the four. */
export function browserLang(): Lang {
  const l = (typeof navigator !== "undefined" ? navigator.language : "en").slice(0, 2).toLowerCase();
  return l === "fr" || l === "es" || l === "ht" ? (l as Lang) : "en";
}

export function fmtTime(iso: string | null | undefined, tz: string, s?: Pick<DisplaySettings, "timeFormat" | "language">): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat(LOCALE[s?.language ?? "en"], { hour: "numeric", minute: "2-digit", hour12: (s?.timeFormat ?? "12") === "12", timeZone: tz }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleTimeString();
  }
}

export function fmtDate(iso: string | null | undefined, tz: string, s?: Pick<DisplaySettings, "dateFormat" | "language">): string {
  if (!iso) return "";
  const f = s?.dateFormat ?? "long";
  const opts: Intl.DateTimeFormatOptions =
    f === "numeric" ? { year: "numeric", month: "2-digit", day: "2-digit" } : f === "short" ? { weekday: "short", month: "short", day: "numeric" } : { weekday: "long", month: "long", day: "numeric", year: "numeric" };
  try {
    return new Intl.DateTimeFormat(LOCALE[s?.language ?? "en"], { ...opts, timeZone: tz }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleDateString();
  }
}

/** "2 h 05 min" / "12 min" / "45 s". */
export function fmtCountdown(ms: number): string {
  if (ms <= 0) return "0 s";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${String(m % 60).padStart(2, "0")} min`;
  return `${Math.floor(h / 24)} d`;
}
