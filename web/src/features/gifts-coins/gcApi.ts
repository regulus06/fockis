import api, { API_BASE_URL } from "../../api/api";

export type Lean = Record<string, any>;
export type FeatureKey = "home" | "waves" | "live" | "music" | "news" | "profile" | "messages" | "academy" | "events" | "portfolio" | "groups";
export type Audience = "everyone" | "followers" | "friends" | "nobody";

export interface Prefs {
  receiving: boolean;
  sending: boolean;
  features: Partial<Record<FeatureKey, boolean>>;
  audience: Audience;
  blockedSenders: string[];
  showTotals: boolean;
  showSenders: boolean;
  showLeaderboard: boolean;
  animations: boolean;
  sounds: boolean;
  notifications: boolean;
  dailyLimit: number | null;
  weeklyLimit: number | null;
  monthlyLimit: number | null;
  maxGiftCoins: number | null;
  confirmGifts: boolean;
  pausedUntil: string | null;
  saved: boolean;
}

export interface CatalogGift {
  id: string;
  key: string | null;
  name: string;
  emoji: string;
  image: string;
  animation: string;
  coinPrice: number;
  category: string | null;
  categoryName: string | null;
}

export interface Summary {
  prefs: Prefs;
  features: { key: FeatureKey; name: string; description: string; icon: string; available: boolean; wired: boolean }[];
  platform: { enabled: boolean; sending: boolean; receiving: boolean; purchases: boolean; animations: boolean; highValueCoins: number; maxQuantity: number };
  eligibility: { minor: boolean; restricted: boolean; sendBlocked: boolean; receiveBlocked: boolean; message: string | null };
  wallet: {
    coins: number;
    periodDays: number;
    giftsSent: number;
    coinsSent: number;
    giftsReceived: number;
    coinsReceived: number;
    earnings: { pending: number; available: number; currency: string };
  };
  catalog: CatalogGift[];
}

export interface Eligibility {
  allowed: boolean;
  reason: string | null;
  message: string | null;
  feature: FeatureKey | null;
  recipientId: string | null;
  animations: boolean;
}

export interface Target {
  recipientId?: string;
  feature?: FeatureKey;
  contentType?: "post" | "wave" | "live" | "profile";
  contentId?: string;
}

export interface CoinPackage {
  id: string;
  name: string;
  coins: number;
  bonus: number;
  totalCoins: number;
  priceCents: number;
  price: number;
  currency: string;
  popular: boolean;
}

const base = API_BASE_URL.replace(/\/+$/, "");

export const gcApi = {
  summary: async (days = 30): Promise<Summary> => (await api.get("/gifts-coins/me", { params: { days } })).data,
  savePrefs: async (body: Partial<Prefs>): Promise<Summary> => (await api.put("/gifts-coins/me/prefs", body)).data,
  blockSender: async (senderId: string, block: boolean) => (await api.post("/gifts-coins/me/block-sender", { senderId, block })).data,
  catalog: async (feature?: FeatureKey): Promise<{ gifts: CatalogGift[]; categories: { key: string; name: string; icon: string }[] }> => (await api.get("/gifts-coins/catalog", { params: { feature } })).data,
  eligibility: async (t: Target): Promise<Eligibility> => (await api.get("/gifts-coins/eligibility", { params: t })).data,
  eligibilityBatch: async (items: Target[]): Promise<{ results: Eligibility[] }> => (await api.post("/gifts-coins/eligibility/batch", { items })).data,
  contentPref: async (type: string, id: string): Promise<{ mode: "default" | "allow" | "disable" }> => (await api.get("/gifts-coins/content-pref", { params: { type, id } })).data,
  setContentPref: async (type: string, id: string, mode: string) => (await api.put("/gifts-coins/content-pref", { type, id, mode })).data,
  send: async (body: Target & { giftId: string; quantity: number; idempotencyKey: string; confirmHighValue?: boolean }) => (await api.post("/gifts-coins/send", body)).data,
  history: async (params: Lean) => (await api.get("/gifts-coins/history", { params })).data,
  walletHistory: async (params: Lean) => (await api.get("/gifts-coins/wallet-history", { params })).data,
  packages: async (): Promise<CoinPackage[]> => {
    const d = (await api.get("/wallet/coin-packages")).data;
    return Array.isArray(d?.packages) ? d.packages : Array.isArray(d) ? d : [];
  },
  createPurchase: async (packageId: string): Promise<{ clientSecret: string; paymentIntentId: string; package: CoinPackage }> => (await api.post("/wallet/buy-coins", { packageId })).data,
  confirmPurchase: async (paymentIntentId: string) => (await api.post("/wallet/confirm-coin-purchase", { paymentIntentId })).data,
};

export const adminGcApi = {
  me: async (): Promise<Record<string, boolean>> => (await api.get("/admin/gifts-coins/me")).data,
  overview: async (days: number) => (await api.get("/admin/gifts-coins/overview", { params: { days } })).data,
  settings: async () => (await api.get("/admin/gifts-coins/settings")).data,
  saveSettings: async (body: Lean) => (await api.put("/admin/gifts-coins/settings", body)).data,
  features: async () => (await api.get("/admin/gifts-coins/features")).data,
  setFeature: async (key: string, body: Lean) => (await api.put(`/admin/gifts-coins/features/${key}`, body)).data,
  categories: async () => (await api.get("/admin/gifts-coins/categories")).data,
  createCategory: async (body: Lean) => (await api.post("/admin/gifts-coins/categories", body)).data,
  updateCategory: async (key: string, body: Lean) => (await api.patch(`/admin/gifts-coins/categories/${key}`, body)).data,
  gifts: async (params: Lean) => (await api.get("/admin/gifts-coins/gifts", { params })).data,
  createGift: async (body: Lean) => (await api.post("/admin/gifts-coins/gifts", body)).data,
  updateGift: async (id: string, body: Lean) => (await api.patch(`/admin/gifts-coins/gifts/${id}`, body)).data,
  reorderGifts: async (ids: string[]) => (await api.post("/admin/gifts-coins/gifts/reorder", { ids })).data,
  uploadGiftImage: async (id: string, file: File) => {
    const f = new FormData();
    f.append("file", file);
    return (await api.post(`/admin/gifts-coins/gifts/${id}/image`, f, { timeout: 120_000, headers: { "Content-Type": "multipart/form-data" } })).data;
  },
  packages: async () => (await api.get("/admin/gifts-coins/packages")).data,
  createPackage: async (body: Lean) => (await api.post("/admin/gifts-coins/packages", body)).data,
  updatePackage: async (id: string, body: Lean) => (await api.patch(`/admin/gifts-coins/packages/${id}`, body)).data,
  commissions: async () => (await api.get("/admin/gifts-coins/commissions")).data,
  previewCommission: async (body: Lean) => (await api.post("/admin/gifts-coins/commissions/preview", body)).data,
  publishCommission: async (body: Lean) => (await api.post("/admin/gifts-coins/commissions", body)).data,
  users: async (q: string) => (await api.get("/admin/gifts-coins/users", { params: { q } })).data,
  user: async (id: string) => (await api.get(`/admin/gifts-coins/users/${id}`)).data,
  restrict: async (id: string, body: Lean) => (await api.put(`/admin/gifts-coins/users/${id}/restrictions`, body)).data,
  giftTransactions: async (params: Lean) => (await api.get("/admin/gifts-coins/gift-transactions", { params })).data,
  coinTransactions: async (params: Lean) => (await api.get("/admin/gifts-coins/coin-transactions", { params })).data,
  exportUrl: (kind: "gifts" | "coins") => `${base}/admin/gifts-coins/export/${kind}`,
  exportCsv: async (kind: "gifts" | "coins", params: Lean) => (await api.get(`/admin/gifts-coins/export/${kind}`, { params, responseType: "blob" })).data as Blob,
  reconciliation: async (page = 1) => (await api.get("/admin/gifts-coins/reconciliation", { params: { page } })).data,
  risk: async (params: Lean) => (await api.get("/admin/gifts-coins/risk", { params })).data,
  resolveRisk: async (ref: string, body: Lean) => (await api.patch(`/admin/gifts-coins/risk/${ref}`, body)).data,
  audit: async (params: Lean) => (await api.get("/admin/gifts-coins/audit", { params })).data,
};

export function errText(e: unknown, fallback = "Something went wrong. Please try again."): string {
  const m = (e as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  if (Array.isArray(m)) return String(m[0]);
  if (typeof m === "string" && m) return m;
  if ((e as { message?: string })?.message === "Network Error") return "You appear to be offline. Check your connection and try again.";
  return fallback;
}

export function errData(e: unknown): Lean {
  return ((e as { response?: { data?: Lean } })?.response?.data ?? {}) as Lean;
}

export const coins = (n: number) => `${Number(n || 0).toLocaleString("en-US")} ${Math.abs(n) === 1 ? "coin" : "coins"}`;
export const money = (cents: number, currency = "USD") => new Intl.NumberFormat("en-US", { style: "currency", currency }).format((cents || 0) / 100);

export function newKey() {
  const r = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `g-${r}`.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60);
}

/** The Fockis iOS/Android app (a WebView). Coins can't be bought there until in-app purchase exists. */
export function inNativeApp() {
  return typeof window !== "undefined" && Boolean((window as unknown as { ReactNativeWebView?: unknown }).ReactNativeWebView);
}
