import { Connection, Types } from "mongoose";

import { TEEN_BLOCKED_CONSENTS, type AgeGroup } from "../age-assurance/age.rules";
import { CONSENT_VERSION } from "./policy.constants";

/**
 * Sign-up writes into the Policy Center's own collections (acceptance
 * records, consent, privacy settings, recent activity) through the shared
 * mongoose connection, so the auth module doesn't import the Policy Center
 * module. When a collection is not registered (unit tests, partial builds)
 * the matching step is skipped and the old sign-up fields still apply.
 */

export type RequiredPolicy = { id: string; slug: string; legacySlugs: string[]; title: string; version: string; versionId: string };

const model = (connection: Connection | undefined, name: string) => connection?.models?.[name] ?? null;

/**
 * Published policies that must be accepted to create an account, from the
 * Policy & Compliance system. Returns null when that system isn't available.
 */
export async function requiredPublishedPolicies(connection: Connection | undefined): Promise<RequiredPolicy[] | null> {
  const policies = model(connection, "Policy");
  if (!policies) return null;
  const rows: any[] = await policies
    .find({ status: "published", publishedVersionId: { $ne: null }, requiredAcceptance: true })
    .select("_id slug legacySlugs title publishedVersion publishedVersionId")
    .lean()
    .exec();
  return rows.map((p) => ({
    id: String(p._id),
    slug: String(p.slug),
    legacySlugs: Array.isArray(p.legacySlugs) ? p.legacySlugs.map(String) : [],
    title: String(p.title ?? p.slug),
    version: String(p.publishedVersion ?? ""),
    versionId: String(p.publishedVersionId),
  }));
}

/** The required versions the browser said it accepted, or the ones it missed. */
export function missingAcceptances(required: RequiredPolicy[], acceptedVersionIds: unknown): RequiredPolicy[] {
  const accepted = new Set((Array.isArray(acceptedVersionIds) ? acceptedVersionIds : []).map((v) => String(v)));
  return required.filter((p) => !accepted.has(p.versionId));
}

export type RegistrationRecord = {
  userId: string;
  policies: RequiredPolicy[];
  acceptedAt: Date;
  countryCode: string;
  ageGroup: AgeGroup;
  /** What the person chose for the optional promotional-email box. */
  marketingEmails: boolean;
};

/** Everything sign-up records outside the user document. Each step is independent. */
export async function recordRegistration(connection: Connection | undefined, r: RegistrationRecord) {
  const acceptances = model(connection, "PolicyAcceptance");
  const consents = model(connection, "UserConsent");
  const consentEvents = model(connection, "UserConsentEvent");
  const privacy = model(connection, "UserPrivacySettings");
  const activity = model(connection, "UserPolicyActivity");
  const result = { acceptances: 0, marketingEmails: false, teenDefaults: false };

  if (acceptances) {
    for (const p of r.policies) {
      await acceptances
        .updateOne(
          { userId: r.userId, versionId: new Types.ObjectId(p.versionId) },
          {
            $setOnInsert: {
              userId: r.userId,
              policyId: new Types.ObjectId(p.id),
              versionId: new Types.ObjectId(p.versionId),
              slug: p.slug,
              version: p.version,
              acceptedAt: r.acceptedAt,
              source: "registration",
              consentType: "required_policy",
              jurisdiction: r.countryCode,
            },
          },
          { upsert: true },
        )
        .exec();
      result.acceptances += 1;
    }
    if (activity && r.policies.length) {
      await activity
        .create({ userId: r.userId, type: "policy_accepted", title: "Policies accepted at sign-up", description: r.policies.map((p) => `${p.title} v${p.version}`).join(", ").slice(0, 300), at: r.acceptedAt })
        .catch(() => null);
    }
  }

  // Promotional email: only adults can opt in. A teen's box is ignored and
  // recorded as "no", so a teen is never enrolled.
  const optIn = r.ageGroup === "adult" && r.marketingEmails === true;
  if (consents) {
    const set: Record<string, unknown> = { consentVersion: CONSENT_VERSION, "choices.marketing_emails": optIn };
    if (r.ageGroup === "teen") for (const key of TEEN_BLOCKED_CONSENTS) set[`choices.${key}`] = false;
    await consents.updateOne({ userId: r.userId }, { $set: set, $setOnInsert: { userId: r.userId } }, { upsert: true }).exec();
    if (consentEvents) await consentEvents.create({ userId: r.userId, changes: { marketing_emails: optIn }, consentVersion: CONSENT_VERSION, at: r.acceptedAt, source: "registration" });
    result.marketingEmails = optIn;
  }

  // Teen accounts start with messages and comments limited to friends.
  if (r.ageGroup === "teen" && privacy) {
    await privacy
      .updateOne({ userId: r.userId }, { $set: { messaging: "friends", comments: "friends" }, $setOnInsert: { userId: r.userId, mutedUserIds: [] } }, { upsert: true })
      .exec();
    result.teenDefaults = true;
  }
  return result;
}
