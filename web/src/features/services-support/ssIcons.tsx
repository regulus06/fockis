/**
 * Icons the page editor can choose (same list as the server) and the
 * Fockis mark used on the Services & Support pages.
 */

import {
  BookOpen,
  Briefcase,
  Building2,
  CalendarDays,
  CheckCircle2,
  Church,
  ClipboardList,
  FolderSearch,
  Globe,
  GraduationCap,
  Grid3x3,
  Headset,
  LifeBuoy,
  Lock,
  Mail,
  MapPin,
  Megaphone,
  MessagesSquare,
  Monitor,
  Palette,
  Phone,
  QrCode,
  Rocket,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Store,
  Users,
  Wifi,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export const SS_ICONS: Record<string, LucideIcon> = {
  briefcase: Briefcase,
  headset: Headset,
  "folder-search": FolderSearch,
  "book-open": BookOpen,
  messages: MessagesSquare,
  calendar: CalendarDays,
  building: Building2,
  globe: Globe,
  store: Store,
  church: Church,
  graduation: GraduationCap,
  cart: ShoppingCart,
  qr: QrCode,
  palette: Palette,
  settings: Settings,
  megaphone: Megaphone,
  grid: Grid3x3,
  shield: ShieldCheck,
  clipboard: ClipboardList,
  phone: Phone,
  "check-circle": CheckCircle2,
  sparkles: Sparkles,
  mail: Mail,
  "map-pin": MapPin,
  users: Users,
  "life-buoy": LifeBuoy,
  wrench: Wrench,
  rocket: Rocket,
  lock: Lock,
  monitor: Monitor,
  wifi: Wifi,
};

export function SsIcon({ name, size = 22, className, strokeWidth = 2 }: { name: string; size?: number; className?: string; strokeWidth?: number }) {
  const I = SS_ICONS[name] ?? Sparkles;
  return <I size={size} className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
}

/** The blue-and-gold Fockis swirl (or an uploaded logo). */
export function FockisMark({ size = 34, src }: { size?: number; src?: string }) {
  if (src) return <img src={src} alt="" width={size} height={size} style={{ objectFit: "contain" }} />;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="fkm-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffd34d" />
          <stop offset="1" stopColor="#f2a900" />
        </linearGradient>
        <linearGradient id="fkm-blue" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1f6bff" />
          <stop offset="1" stopColor="#0a3cc2" />
        </linearGradient>
      </defs>
      <path d="M50 14c-9-6-23-6-32 3-9 9-9 23 0 32 3 3 7 5 11 6-6-4-10-11-9-18 1-11 11-19 22-18 3 0 6 1 8 2z" fill="url(#fkm-gold)" />
      <path d="M14 50c9 6 23 6 32-3 9-9 9-23 0-32-3-3-7-5-11-6 6 4 10 11 9 18-1 11-11 19-22 18-3 0-6-1-8-2z" fill="url(#fkm-blue)" />
    </svg>
  );
}
