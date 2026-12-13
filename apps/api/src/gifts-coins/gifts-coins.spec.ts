import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { Types } from "mongoose";

import {
  GLOBAL_DEFAULTS,
  LEGACY_POLICY,
  PREF_DEFAULTS,
  cleanGift,
  cleanPackage,
  cleanPrefs,
  csvCell,
  evaluate,
  giftOffered,
  overLimit,
  packageOffered,
  receivingDefault,
  splitCoins,
  type Facts,
} from "./gc.rules";
import { GcSendService } from "./gc-send.service";
import { LegacyGiftSendController } from "./gc.controller";
import { WalletService } from "../wallet/wallet.service";
import { EarningsService } from "../earnings/earnings.service";

process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "sk_test_fake";

const id = () => new Types.ObjectId().toHexString();

/* ------------------------------------------------------------------ facts builder */

function facts(over: Partial<Facts> & { senderPrefs?: Partial<typeof PREF_DEFAULTS>; recipientPrefs?: Partial<typeof PREF_DEFAULTS>; globalOver?: Partial<typeof GLOBAL_DEFAULTS> } = {}): Facts {
  const s = id();
  const r = id();
  return {
    global: { ...GLOBAL_DEFAULTS, ...(over.globalOver ?? {}) },
    feature: { key: "home", sendEnabled: true, receiveEnabled: true, blockedCountries: [] },
    sender: { id: s, active: true, ageGroup: "adult", country: "US", prefs: { ...PREF_DEFAULTS, ...(over.senderPrefs ?? {}) }, restriction: null },
    recipient: { id: r, active: true, ageGroup: "adult", country: "US", prefs: { ...PREF_DEFAULTS, receiving: true, ...(over.recipientPrefs ?? {}) }, restriction: null },
    content: { exists: true, ownerId: r, mode: "default" },
    relation: { blocked: false, follows: false, friends: false },
    ...over,
  } as Facts;
}

describe("Gifts & Coins — permission hierarchy (spec §42–43)", () => {
  it("Scenario A: admin on, recipient on, post on → allowed", () => {
    expect(evaluate(facts())).toBe("ok");
  });

  it("Scenario B: recipient turned receiving off → nobody can send", () => {
    expect(evaluate(facts({ recipientPrefs: { receiving: false } }))).toBe("recipient_pref_off");
  });

  it("Scenario C: admin turned the feature off → unavailable even though the user allows it", () => {
    const f = facts();
    f.feature.receiveEnabled = false;
    expect(evaluate(f)).toBe("feature_receive_off");
  });

  it("Scenario D: gifts disabled on one post only", () => {
    const f = facts();
    f.content = { exists: true, ownerId: f.recipient.id, mode: "disable" };
    expect(evaluate(f)).toBe("content_off");
    const other = facts();
    expect(evaluate(other)).toBe("ok");
  });

  it("a content setting can't override an account or feature 'off'", () => {
    const f = facts({ recipientPrefs: { receiving: false } });
    f.content = { exists: true, ownerId: f.recipient.id, mode: "allow" };
    expect(evaluate(f)).toBe("recipient_pref_off");
    const g = facts({ recipientPrefs: { features: { home: false } } });
    g.content = { exists: true, ownerId: g.recipient.id, mode: "allow" };
    expect(evaluate(g)).toBe("recipient_feature_off");
  });

  it("platform switches come first", () => {
    expect(evaluate(facts({ globalOver: { enabled: false } }))).toBe("system_off");
    expect(evaluate(facts({ globalOver: { sendingEnabled: false } }))).toBe("sending_off");
    expect(evaluate(facts({ globalOver: { receivingEnabled: false } }))).toBe("receiving_off");
    expect(evaluate(facts({ globalOver: { monetizationEnabled: false } }))).toBe("receiving_off");
  });

  it("sender must be signed in, not the recipient, active, unrestricted and opted in", () => {
    expect(evaluate({ ...facts(), sender: null })).toBe("sign_in");
    const self = facts();
    self.sender!.id = self.recipient.id;
    expect(evaluate(self)).toBe("self");
    const off = facts({ senderPrefs: { sending: false } });
    expect(evaluate(off)).toBe("sender_pref_off");
    const r = facts();
    r.sender!.restriction = { sendBlocked: true };
    expect(evaluate(r)).toBe("sender_restricted");
    const paused = facts({ senderPrefs: { pausedUntil: new Date(Date.now() + 3600_000) } });
    expect(evaluate(paused)).toBe("sender_paused");
  });

  it("gifts only go to the content owner", () => {
    const f = facts();
    f.content = { exists: true, ownerId: id(), mode: "default" };
    expect(evaluate(f)).toBe("not_owner");
  });

  it("audience and blocks", () => {
    expect(evaluate(facts({ recipientPrefs: { audience: "nobody" } }))).toBe("audience");
    expect(evaluate(facts({ recipientPrefs: { audience: "followers" } }))).toBe("audience");
    const fol = facts({ recipientPrefs: { audience: "followers" } });
    fol.relation.follows = true;
    expect(evaluate(fol)).toBe("ok");
    const fr = facts({ recipientPrefs: { audience: "friends" } });
    fr.relation.follows = true;
    expect(evaluate(fr)).toBe("audience");
    fr.relation.friends = true;
    expect(evaluate(fr)).toBe("ok");
    const b = facts();
    b.relation.blocked = true;
    expect(evaluate(b)).toBe("blocked");
    const list = facts();
    list.recipient.prefs.blockedSenders = [list.sender!.id];
    expect(evaluate(list)).toBe("blocked");
  });

  it("minors never take part in financial gifting", () => {
    const s = facts();
    s.sender!.ageGroup = "teen";
    expect(evaluate(s)).toBe("sender_minor");
    const r = facts();
    r.recipient.ageGroup = "teen";
    expect(evaluate(r)).toBe("recipient_minor");
    const u = facts({ globalOver: { unknownAge: "block" } });
    u.sender!.ageGroup = "unknown";
    expect(evaluate(u)).toBe("age_unknown");
  });

  it("administrative restriction on the recipient wins over their own 'on'", () => {
    const f = facts();
    f.recipient.restriction = { receiveBlocked: true };
    expect(evaluate(f)).toBe("recipient_restricted");
  });

  it("regional restrictions", () => {
    const f = facts({ globalOver: { blockedCountries: ["US"] } });
    expect(evaluate(f)).toBe("region");
  });

  it("at commit: gift availability, risk hold, limits, balance", () => {
    const base = { totalCoins: 100, giftActive: true, balance: 500, windows: { day: 0, week: 0, month: 0 }, riskHold: false };
    expect(evaluate({ ...facts(), spend: base })).toBe("ok");
    expect(evaluate({ ...facts(), spend: { ...base, giftActive: false } })).toBe("gift_unavailable");
    expect(evaluate({ ...facts(), spend: { ...base, riskHold: true } })).toBe("risk");
    expect(evaluate({ ...facts(), spend: { ...base, balance: 99 } })).toBe("balance");
    expect(evaluate({ ...facts({ senderPrefs: { dailyLimit: 150 } }), spend: { ...base, windows: { day: 100, week: 100, month: 100 } } })).toBe("limit");
  });
});

describe("Gifts & Coins — rules", () => {
  it("receiving is opt-in for new accounts and kept for older ones", () => {
    const since = new Date("2026-12-01T00:00:00Z");
    expect(receivingDefault("2026-01-01T00:00:00Z", since)).toBe(true);
    expect(receivingDefault("2026-12-05T00:00:00Z", since)).toBe(false);
    expect(receivingDefault(undefined, since)).toBe(false);
  });

  it("personal limits can only be stricter than the platform's", () => {
    const g = { ...GLOBAL_DEFAULTS, dailyCoinsMax: 100 };
    const p = { ...PREF_DEFAULTS, dailyLimit: 1000 };
    expect(overLimit(150, { day: 0, week: 0, month: 0 }, p, g)).toBe(true);
    expect(overLimit(50, { day: 0, week: 0, month: 0 }, { ...PREF_DEFAULTS, maxGiftCoins: 40 }, GLOBAL_DEFAULTS)).toBe(true);
  });

  it("commission split uses integer cents and never loses or invents money", () => {
    expect(splitCoins(100, LEGACY_POLICY)).toEqual({ grossCents: 100, creatorCents: 100, platformCents: 0 });
    for (const coins of [1, 7, 99, 101, 12345]) {
      const s = splitCoins(coins, { version: 2, centsPer100Coins: 100, creatorShareBps: 7000, currency: "usd" });
      expect(Number.isInteger(s.creatorCents) && Number.isInteger(s.platformCents)).toBe(true);
      expect(s.creatorCents + s.platformCents).toBe(s.grossCents);
    }
    expect(() => splitCoins(1.5, LEGACY_POLICY)).toThrow();
  });

  it("validates preferences", () => {
    expect(() => cleanPrefs({ audience: "everyone-ever" }, PREF_DEFAULTS)).toThrow();
    expect(() => cleanPrefs({ dailyLimit: -5 }, PREF_DEFAULTS)).toThrow();
    expect(() => cleanPrefs({ dailyLimit: 500, weeklyLimit: 100 }, PREF_DEFAULTS)).toThrow();
    const p = cleanPrefs({ receiving: true, features: { live: false, bogus: true }, unknownKey: 1 }, PREF_DEFAULTS);
    expect(p.receiving).toBe(true);
    expect(p.features).toEqual({ live: false });
    expect((p as any).unknownKey).toBeUndefined();
  });

  it("catalog and package validation", () => {
    expect(() => cleanGift({ name: "Rose", key: "Rose Gift", coinPrice: 1 })).toThrow();
    expect(() => cleanGift({ name: "Rose", key: "rose", coinPrice: 0 })).toThrow();
    expect(cleanGift({ name: "Rose", key: "rose", coinPrice: 1, status: "active" }).isActive).toBe(true);
    expect(() => cleanPackage({ key: "p", name: "Pack", coins: 100, priceCents: 10 })).toThrow();
    expect(cleanPackage({ key: "starter", name: "Starter", coins: 100, bonus: 0, priceCents: 99 }).priceCents).toBe(99);
  });

  it("gift and package availability windows", () => {
    const now = new Date("2026-12-09T12:00:00Z");
    expect(giftOffered({ isActive: true, features: ["live"] }, "home", "", now)).toBe(false);
    expect(giftOffered({ isActive: true, endsAt: "2026-12-01" }, "home", "", now)).toBe(false);
    expect(giftOffered({ isActive: true, status: "archived" }, "home", "", now)).toBe(false);
    expect(giftOffered({ isActive: true }, "home", "", now)).toBe(true);
    expect(packageOffered({ status: "active", platforms: ["ios"] }, "web", "", now)).toBe(false);
    expect(packageOffered({ status: "active", platforms: ["web"] }, "web", "", now)).toBe(true);
  });

  it("CSV export neutralises spreadsheet formulas", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
  });
});

/* ------------------------------------------------------------------ send service */

function sendHarness(opts: { reason?: string; balance?: number; earningFails?: boolean; highValue?: number } = {}) {
  const giftId = id();
  const senderId = id();
  const recipientId = id();
  const txs: any[] = [];
  const Txs = {
    findOne: jest.fn((q: any) => ({ lean: async () => txs.find((t) => String(t.senderId) === String(q.senderId) && t.idempotencyKey === q.idempotencyKey) ?? null })),
    create: jest.fn(async (doc: any) => {
      if (doc.idempotencyKey && txs.some((t) => String(t.senderId) === String(doc.senderId) && t.idempotencyKey === doc.idempotencyKey)) throw Object.assign(new Error("dup"), { code: 11000 });
      const row = { ...doc, _id: new Types.ObjectId() };
      txs.push(row);
      return { toObject: () => row };
    }),
    updateOne: jest.fn(async (q: any, u: any) => {
      const t = txs.find((x) => String(x._id) === String(q._id));
      if (t) Object.assign(t, u.$set);
    }),
  };
  const Gift = { findById: () => ({ lean: async () => ({ _id: new Types.ObjectId(giftId), name: "Rose", emoji: "🌹", coinPrice: 10, isActive: true }) }) };
  let balance = opts.balance ?? 1000;
  const wallet = {
    spendCoins: jest.fn(async (_u: string, amount: number) => {
      if (balance < amount) throw new BadRequestException("Not enough coins.");
      balance -= amount;
      return { coins: balance };
    }),
    refundGiftDebit: jest.fn(async (_u: string, amount: number) => {
      balance += amount;
      return { refunded: true };
    }),
  };
  const earnings = {
    recordGiftEarning: jest.fn(async () => {
      if (opts.earningFails) throw new Error("db down");
      return {};
    }),
  };
  const collection = () => ({
    findOne: async () => ({ coins: balance }),
    aggregate: () => ({ toArray: async () => [] }),
    findOneAndUpdate: async () => ({ giftsCount: 1 }),
  });
  const gc: any = {
    connection: { models: { GiftTransaction: Txs, Gift }, collection },
    config: async () => ({ ...GLOBAL_DEFAULTS, highValueCoins: opts.highValue ?? 1000 }),
    userFacts: async () => ({ country: "US", name: "Ana" }),
    riskHold: async () => false,
    policy: async () => LEGACY_POLICY,
    flag: jest.fn(async () => "RSK-1"),
    wallet,
    earnings,
    check: jest.fn(async (_s: string, _t: any, spend: any) => ({
      reason: opts.reason ?? (spend && spend.balance < spend.totalCoins ? "balance" : "ok"),
      resolved: { recipientId, feature: "home", content: { type: "post", id: "p1", exists: true, ownerId: recipientId, visibleTo: "everyone", postId: id() } },
      facts: { recipient: { prefs: { notifications: true } } },
    })),
  };
  const gateway = { sendGiftAnimation: jest.fn(), sendGiftUpdateToPost: jest.fn() };
  const notifications = { create: jest.fn(async () => ({})) };
  const svc = new GcSendService(gc, gateway as any, notifications as any);
  return { svc, gc, wallet, earnings, txs, giftId, senderId, recipientId, getBalance: () => balance };
}

describe("Gifts & Coins — sending", () => {
  it("sends, takes coins once, records the creator earning with a holding period", async () => {
    const h = sendHarness();
    const r = await h.svc.send(h.senderId, { giftId: h.giftId, quantity: 2, contentType: "post", contentId: "p1", idempotencyKey: "key-12345678" });
    expect(r.success).toBe(true);
    expect(r.spentCoins).toBe(20);
    expect(h.getBalance()).toBe(980);
    expect(h.txs[0].status).toBe("completed");
    expect(h.txs[0].creatorCents).toBe(20);
    const call = (h.earnings.recordGiftEarning.mock.calls[0] as any[])[0];
    expect(call.amountCents).toBe(20);
    expect(call.availableAt.getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);
  });

  it("a retried request with the same key doesn't send twice", async () => {
    const h = sendHarness();
    await h.svc.send(h.senderId, { giftId: h.giftId, idempotencyKey: "retry-key-001" });
    const again = await h.svc.send(h.senderId, { giftId: h.giftId, idempotencyKey: "retry-key-001" });
    expect((again as any).alreadyProcessed).toBe(true);
    expect(h.wallet.spendCoins).toHaveBeenCalledTimes(1);
    expect(h.getBalance()).toBe(990);
  });

  it("Scenario F: recipient turned gifts off before confirmation → rejected, no coins taken", async () => {
    const h = sendHarness({ reason: "recipient_pref_off" });
    await expect(h.svc.send(h.senderId, { giftId: h.giftId })).rejects.toBeInstanceOf(Error);
    expect(h.wallet.spendCoins).not.toHaveBeenCalled();
    expect(h.txs).toHaveLength(0);
  });

  it("insufficient balance → clear error with the shortfall, nothing taken", async () => {
    const h = sendHarness({ balance: 5 });
    await expect(h.svc.send(h.senderId, { giftId: h.giftId })).rejects.toMatchObject({ response: { code: "INSUFFICIENT_BALANCE", available: 5, required: 10, needed: 5 } });
    expect(h.wallet.spendCoins).not.toHaveBeenCalled();
  });

  it("if the earning can't be recorded, the coins go back and the gift is marked failed", async () => {
    const h = sendHarness({ earningFails: true });
    await expect(h.svc.send(h.senderId, { giftId: h.giftId })).rejects.toMatchObject({ response: { code: "SEND_FAILED" } });
    expect(h.wallet.refundGiftDebit).toHaveBeenCalledTimes(1);
    expect(h.getBalance()).toBe(1000);
    expect(h.txs[0].status).toBe("failed");
    expect(h.gc.flag).toHaveBeenCalled();
  });

  it("high-value gifts need a second confirmation", async () => {
    const h = sendHarness({ highValue: 10 });
    await expect(h.svc.send(h.senderId, { giftId: h.giftId })).rejects.toMatchObject({ response: { code: "CONFIRM_HIGH_VALUE" } });
    expect(h.wallet.spendCoins).not.toHaveBeenCalled();
    const ok = await h.svc.send(h.senderId, { giftId: h.giftId, confirmHighValue: true });
    expect(ok.success).toBe(true);
  });

  it("rejects invalid quantities", async () => {
    const h = sendHarness();
    await expect(h.svc.send(h.senderId, { giftId: h.giftId, quantity: 0 })).rejects.toBeInstanceOf(BadRequestException);
    await expect(h.svc.send(h.senderId, { giftId: h.giftId, quantity: 1.5 })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("legacy POST /gifts/send uses the signed-in sender and rejects someone else's ID", async () => {
    const send = jest.fn(async () => ({ success: true }));
    const ctrl = new LegacyGiftSendController({ send } as any);
    const me = id();
    expect(() => ctrl.send({ user: { id: me } } as any, { senderId: id(), receiverId: id(), giftId: id() })).toThrow(ForbiddenException);
    expect(() => ctrl.send({} as any, { senderId: me, receiverId: id(), giftId: id() })).toThrow(ForbiddenException);
    await ctrl.send({ user: { id: me } } as any, { receiverId: id(), giftId: id(), postId: id() });
    expect(((send.mock.calls[0] as any[])[0])).toBe(me);
  });
});

/* ------------------------------------------------------------------ wallet credit */

describe("Coin purchases", () => {
  function walletHarness() {
    const ledger: any[] = [];
    let coins = 0;
    const coinModel: any = {
      create: jest.fn(async (doc: any) => {
        if (doc.type === "PURCHASE" && ledger.some((l) => l.type === "PURCHASE" && l.referenceId === doc.referenceId)) throw Object.assign(new Error("dup"), { code: 11000 });
        const row = { ...doc, _id: new Types.ObjectId() };
        ledger.push(row);
        return row;
      }),
      countDocuments: jest.fn(async (q: any) => ledger.filter((l) => l.type === q.type && l.referenceId === q.referenceId).length),
      findOne: jest.fn(() => ({ sort: () => ({ lean: async () => ledger[0] }) })),
      deleteOne: jest.fn(),
    };
    const walletModel: any = {
      findOneAndUpdate: jest.fn(async (_q: any, u: any) => {
        coins += u.$inc.coins;
        return { coins, totalPurchased: coins };
      }),
      findOne: jest.fn(async () => ({ coins })),
      create: jest.fn(async () => ({ coins })),
    };
    const svc = new WalletService(walletModel, coinModel, { models: {} } as any);
    return { svc, ledger, getCoins: () => coins };
  }

  const userId = id();
  const pi = (over: any = {}) => ({ id: "pi_123", status: "succeeded", amount: 499, currency: "usd", metadata: { type: "coin_purchase", userId, packageId: "starter", baseCoins: "500", bonusCoins: "50", totalCoins: "550", priceCents: "499" }, ...over }) as any;

  it("credits the server-recorded coins once, even when the confirmation is replayed", async () => {
    const h = walletHarness();
    const first = await h.svc.creditCoinPurchase(pi());
    const replay = await h.svc.creditCoinPurchase(pi());
    expect(first.addedCoins).toBe(550);
    expect((replay as any).alreadyProcessed).toBe(true);
    expect(h.getCoins()).toBe(550);
    expect(h.ledger).toHaveLength(1);
  });

  it("rejects unpaid, mismatched or foreign payments", async () => {
    const h = walletHarness();
    await expect(h.svc.creditCoinPurchase(pi({ status: "processing" }))).rejects.toBeInstanceOf(BadRequestException);
    await expect(h.svc.creditCoinPurchase(pi({ amount: 1 }))).rejects.toBeInstanceOf(BadRequestException);
    await expect(h.svc.creditCoinPurchase(pi({ metadata: { ...pi().metadata, type: "other" } }))).rejects.toBeInstanceOf(BadRequestException);
    expect(h.getCoins()).toBe(0);
  });
});

/* ------------------------------------------------------------------ earnings */

describe("Creator earnings", () => {
  function earningsHarness(txs: any[], pending: number) {
    const account: any = { creatorId: null, pendingBalance: pending, availableBalance: 0 };
    const earningModel: any = {
      findOne: jest.fn(async () => account),
      findOneAndUpdate: jest.fn(async (q: any, u: any) => {
        if (q.pendingBalance && account.pendingBalance < q.pendingBalance.$gte) return null;
        account.pendingBalance += u.$inc.pendingBalance ?? 0;
        account.availableBalance += u.$inc.availableBalance ?? 0;
        return account;
      }),
    };
    const transactionModel: any = {
      find: jest.fn((q: any) => ({
        select: () => ({
          limit: () => ({
            lean: async () =>
              txs.filter((t) => !t.settledAt && q.$or.some((c: any) => (c.availableAt?.$lte ? t.availableAt && t.availableAt <= c.availableAt.$lte : !t.availableAt && t.createdAt <= c.createdAt.$lte))),
          }),
        }),
      })),
      findOneAndUpdate: jest.fn(async (q: any, u: any) => {
        const t = txs.find((x) => x._id === q._id && !x.settledAt);
        if (!t) return null;
        Object.assign(t, u.$set);
        return t;
      }),
      updateOne: jest.fn(async (q: any, u: any) => Object.assign(txs.find((x) => x._id === q._id), u.$set)),
    };
    const svc = new EarningsService(earningModel, transactionModel, {} as any);
    return { svc, account };
  }

  it("only matured earnings become available, each exactly once", async () => {
    const now = Date.now();
    const txs = [
      { _id: "a", amountCents: 500, availableAt: new Date(now - 1000), settledAt: null },
      { _id: "b", amountCents: 300, availableAt: new Date(now + 86_400_000), settledAt: null },
      { _id: "c", amount: 2, availableAt: null, createdAt: new Date(now - 30 * 86_400_000), settledAt: null },
    ];
    const h = earningsHarness(txs, 10);
    await h.svc.settlePendingEarnings(id());
    expect(h.account.availableBalance).toBeCloseTo(7);
    expect(h.account.pendingBalance).toBeCloseTo(3);
    await h.svc.settlePendingEarnings(id());
    expect(h.account.availableBalance).toBeCloseTo(7);
  });

  it("payout requests respect the Gifts & Coins gate", async () => {
    const h = earningsHarness([], 0);
    h.svc.setPayoutGate(async () => "New payout requests are paused on Fockis right now. Your earnings are safe.");
    await expect(h.svc.requestWithdrawal(id(), { amount: 20 } as any)).rejects.toThrow(/paused/);
  });
});
