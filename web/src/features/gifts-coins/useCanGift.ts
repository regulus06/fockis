import { useEffect, useState } from "react";

import { getToken } from "../../utils/auth";
import { gcApi, type Eligibility, type Target } from "./gcApi";

/**
 * Decides whether a gift button should be shown. Requests from every card on
 * screen are batched into one call; answers are cached for a minute. Hiding a
 * button is only a convenience: the server checks everything again on send.
 */
const TTL = 60_000;
const cache = new Map<string, { at: number; value: Eligibility }>();
const waiting = new Map<string, { target: Target; resolve: (e: Eligibility) => void }[]>();
let timer: number | undefined;

const keyOf = (t: Target) => JSON.stringify([t.recipientId ?? "", t.feature ?? "", t.contentType ?? "", t.contentId ?? ""]);

function flush() {
  timer = undefined;
  const batch = [...waiting.entries()].slice(0, 50);
  for (const [k] of batch) waiting.delete(k);
  if (waiting.size) timer = window.setTimeout(flush, 0);
  if (!batch.length) return;
  gcApi
    .eligibilityBatch(batch.map(([, list]) => list[0].target))
    .then(({ results }) => {
      batch.forEach(([k, list], i) => {
        const value = results[i] ?? { allowed: false, reason: null, message: null, feature: null, recipientId: null, animations: false };
        cache.set(k, { at: Date.now(), value });
        list.forEach((w) => w.resolve(value));
      });
    })
    .catch(() => {
      batch.forEach(([, list]) => list.forEach((w) => w.resolve({ allowed: false, reason: "error", message: null, feature: null, recipientId: null, animations: false })));
    });
}

export function checkGift(target: Target): Promise<Eligibility> {
  const k = keyOf(target);
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < TTL) return Promise.resolve(hit.value);
  return new Promise((resolve) => {
    const list = waiting.get(k) ?? [];
    list.push({ target, resolve });
    waiting.set(k, list);
    if (timer === undefined) timer = window.setTimeout(flush, 30);
  });
}

/** Forget cached answers (after a gift is sent or settings change). */
export function clearGiftCache() {
  cache.clear();
}

export function useCanGift(target: Target | null): boolean {
  const [allowed, setAllowed] = useState(false);
  const k = target ? keyOf(target) : "";
  useEffect(() => {
    if (!target || !getToken()) {
      setAllowed(false);
      return;
    }
    let live = true;
    void checkGift(target).then((e) => live && setAllowed(e.allowed || e.reason === "balance"));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k]);
  return allowed;
}
