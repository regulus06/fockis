import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Connection, Types } from "mongoose";

import { AGE_ERROR_MESSAGES, TEEN_BLOCKED_CONSENTS, ageGroupOf, checkAge, type AgeGroup, type AssuranceMethod, type AssuranceStatus } from "../age-assurance/age.rules";
import { CONSENT_VERSION } from "./policy.constants";

const model = (connection: Connection | undefined, name: string) => connection?.models?.[name] ?? null;

/**
 * Teen protections that live in other settings: messages and comments from
 * friends only (unless already stricter) and promotional consents off.
 * Used when an account becomes a teen account after sign-up.
 */
export async function applyTeenDefaults(connection: Connection | undefined, userId: string, source: string) {
  const privacy = model(connection, "UserPrivacySettings");
  if (privacy) {
    const doc: any = await privacy.findOne({ userId }).select("messaging comments").lean().exec();
    const set: Record<string, string> = {};
    if (!doc || (doc.messaging ?? "everyone") === "everyone") set.messaging = "friends";
    if (!doc || (doc.comments ?? "everyone") === "everyone") set.comments = "friends";
    if (Object.keys(set).length) await privacy.updateOne({ userId }, { $set: set, $setOnInsert: { userId, mutedUserIds: [] } }, { upsert: true }).exec();
  }
  const consents = model(connection, "UserConsent");
  if (consents) {
    const doc: any = await consents.findOne({ userId }).select("choices").lean().exec();
    const turnedOff = TEEN_BLOCKED_CONSENTS.filter((k) => doc?.choices?.[k] === true);
    const set: Record<string, unknown> = { consentVersion: CONSENT_VERSION };
    for (const k of TEEN_BLOCKED_CONSENTS) set[`choices.${k}`] = false;
    await consents.updateOne({ userId }, { $set: set, $setOnInsert: { userId } }, { upsert: true }).exec();
    const events = model(connection, "UserConsentEvent");
    if (events && turnedOff.length) await events.create({ userId, changes: Object.fromEntries(turnedOff.map((k) => [k, false])), consentVersion: CONSENT_VERSION, at: new Date(), source });
  }
}

/**
 * Records a date of birth for an account and works out its age group again.
 * Used for a first date of birth on older accounts and for corrections that
 * staff approved. Never marks the age as independently verified.
 */
export async function applyDateOfBirth(connection: Connection | undefined, userId: string, dateOfBirth: string, method: AssuranceMethod) {
  const users = model(connection, "User");
  if (!users || !Types.ObjectId.isValid(userId)) throw new NotFoundException("Account not found.");
  const user: any = await users.findById(userId).select("birthDate countryCode").lean().exec();
  if (!user) throw new NotFoundException("Account not found.");
  const check = checkAge(dateOfBirth, user.countryCode);
  if (!check.valid) throw new BadRequestException(AGE_ERROR_MESSAGES[check.reason]);
  const previousGroup: AgeGroup = ageGroupOf(user);
  const status: AssuranceStatus = check.eligible ? "eligibility_determined" : "additional_verification_required";
  const set: Record<string, unknown> = {
    birthDate: check.dateOfBirth,
    ageAssurance: { status, method, ageGroup: check.ageGroup, minimumAge: check.minimumAge, recordedAt: new Date(), verifiedAt: null },
  };
  if (check.ageGroup === "teen" && previousGroup !== "teen") set.isPrivate = true;
  await users.updateOne({ _id: new Types.ObjectId(userId) }, { $set: set }).exec();
  if (check.ageGroup === "teen") await applyTeenDefaults(connection, userId, method);
  return { previousGroup, ageGroup: check.ageGroup, eligible: check.eligible, status };
}
