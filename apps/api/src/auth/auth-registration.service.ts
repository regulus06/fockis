
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  Optional,
} from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import type { Connection } from "mongoose";

import * as bcrypt from "bcryptjs";

import { UsersService } from "../users/users.service";

import {
  formatPublicFockisId,
} from "../users/constants/fockis-country.constants";

import { AuthSecurityService } from "./auth-security.service";

import { AGE_ERROR_MESSAGES, checkAge } from "../age-assurance/age.rules";
import {
  missingAcceptances,
  recordRegistration,
  requiredPublishedPolicies,
  type RequiredPolicy,
} from "../policy-center/registration-records";

interface RegistrationConsent {
  termsAccepted: boolean;
  acceptedPolicies: string[];
  policyAcceptanceVersion: string;
  policyAcceptedAt?: Date;
  /** Published policy version IDs shown in the sign-up policy review. */
  acceptedPolicyVersions?: string[];
  /** Optional promotional emails box (unchecked by default). */
  marketingEmails?: boolean;
}

export interface RegistrationAge {
  /** YYYY-MM-DD, typed by the person signing up. */
  dateOfBirth?: string;
}

// Every policy on the sign-up checkbox must be accepted. Must match the policies listed on the sign-up checkbox (web/src/pages/Register.tsx).
const REQUIRED_POLICIES = [
  "terms",
  "privacy",
  "community-guidelines",
  "child-safety",
  "payments",
  "shop-advertising",
  "copyright",
] as const;

@Injectable()
export class AuthRegistrationService {
  private readonly PASSWORD_BCRYPT_ROUNDS = 12;
  private readonly logger = new Logger(AuthRegistrationService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly securityService: AuthSecurityService,
    @Optional() @InjectConnection() private readonly connection?: Connection,
  ) {}

  async register(
    username: string,
    email: string,
    password: string,
    firstName?: string,
    lastName?: string,
    countryCode?: string,
    consent?: RegistrationConsent,
    ageInput?: RegistrationAge,
  ) {
    const normalizedEmail = String(email || "")
      .toLowerCase()
      .trim();

    const normalizedUsername = String(username || "")
      .trim()
      .toLowerCase();

    const normalizedFirstName = String(firstName || "").trim();
    const normalizedLastName = String(lastName || "").trim();

    const normalizedCountryCode = String(countryCode || "")
      .trim()
      .toUpperCase();

    if (!normalizedUsername) {
      throw new BadRequestException("Username is required.");
    }

    if (!/^[a-z0-9._]{3,30}$/.test(normalizedUsername)) {
      throw new BadRequestException(
        "Username can only use letters, numbers, dots and underscores (3-30 characters). Do not use your email address.",
      );
    }

    if (!normalizedEmail) {
      throw new BadRequestException("Email is required.");
    }

    if (
      normalizedEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
    ) {
      throw new BadRequestException(
        "Please provide a valid email address.",
      );
    }

    if (!password) {
      throw new BadRequestException("Password is required.");
    }

    if (!/^[A-Z]{2}$/.test(normalizedCountryCode)) {
      throw new BadRequestException(
        "A valid two-letter country code is required.",
      );
    }

    // Age eligibility is decided here, from the date of birth, never from
    // anything the browser says about the age group.
    const age = checkAge(ageInput?.dateOfBirth, normalizedCountryCode);
    if (!age.valid) {
      throw new BadRequestException({
        statusCode: 400,
        code: "AGE_INVALID",
        reason: age.reason,
        message: AGE_ERROR_MESSAGES[age.reason],
      });
    }
    if (!age.eligible) {
      throw new BadRequestException({
        statusCode: 400,
        code: "AGE_INELIGIBLE",
        minimumAge: age.minimumAge,
        message: `You must be at least ${age.minimumAge} years old to create a Fockis account.`,
      });
    }

    if (!consent || consent.termsAccepted !== true) {
      throw new BadRequestException(
        "You must accept the terms and policies to create an account.",
      );
    }

    if (
      !Array.isArray(consent.acceptedPolicies) ||
      !REQUIRED_POLICIES.every((policy) =>
        consent.acceptedPolicies.includes(policy),
      )
    ) {
      throw new BadRequestException(
        "You must accept all required policies to create an account.",
      );
    }

    if (
      typeof consent.policyAcceptanceVersion !== "string" ||
      !consent.policyAcceptanceVersion.trim() ||
      consent.policyAcceptanceVersion.trim().length > 50
    ) {
      throw new BadRequestException(
        "A valid policy acceptance version is required.",
      );
    }

    // The exact published versions shown in the policy review must all be
    // accepted. If an admin published a new version in the meantime, the
    // person is asked to review again.
    const required = await requiredPublishedPolicies(this.connection);
    let acceptedVersions: RequiredPolicy[] = [];
    if (required && required.length) {
      const missing = missingAcceptances(required, consent.acceptedPolicyVersions);
      if (missing.length) {
        throw new ConflictException({
          statusCode: 409,
          code: "POLICIES_CHANGED",
          policies: missing.map((p) => p.slug),
          message: "Fockis policies were updated. Please review and accept the latest versions.",
        });
      }
      acceptedVersions = required;
    }

    const existing = await this.usersService.findByEmail(
      normalizedEmail,
    );

    if (existing) {
      throw new BadRequestException("Email already exists.");
    }

    await this.securityService.validateNewPassword(password);

    // The sign-up form promises this rule, so the server checks it too.
    const lowered = String(password).toLowerCase();
    const personal = [
      normalizedFirstName,
      normalizedLastName,
      normalizedUsername,
      normalizedEmail.split("@")[0] ?? "",
    ]
      .map((part) => part.toLowerCase())
      .filter((part) => part.length >= 3);
    if (personal.some((part) => lowered.includes(part))) {
      throw new BadRequestException(
        "Don't use your name, username or email in your password.",
      );
    }

    const hash = await bcrypt.hash(
      password,
      this.PASSWORD_BCRYPT_ROUNDS,
    );

    const acceptedAt = new Date();
    const isTeen = age.ageGroup === "teen";

    const user = await this.usersService.create({
      username: normalizedUsername,
      email: normalizedEmail,
      password: hash,
      firstName: normalizedFirstName,
      lastName: normalizedLastName,
      countryCode: normalizedCountryCode,

      termsAccepted: true,
      acceptedPolicies: [...REQUIRED_POLICIES],
      policyAcceptanceVersion:
        consent.policyAcceptanceVersion.trim(),
      policyAcceptedAt: acceptedAt,

      // Self-declared date of birth, checked against the age rules.
      // Not independently verified.
      birthDate: age.dateOfBirth,
      ageAssurance: {
        status: "eligibility_determined",
        method: "self_declared",
        ageGroup: age.ageGroup,
        minimumAge: age.minimumAge,
        recordedAt: acceptedAt,
        verifiedAt: null,
      },
      // Teen accounts start private.
      ...(isTeen ? { isPrivate: true } : {}),

      mustChangePassword: false,
      passwordHistory: [],
      passwordChangedAt: new Date(),
      passwordResetByAdmin: false,
      failedLoginAttempts: 0,
      lastFailedLoginAt: null,
      lockedUntil: null,
      lockoutCount: 0,
      lastLoginAt: null,
      lastLoginIp: null,
      lastLoginUserAgent: null,
      lastActiveAt: null,
      online: false,
      lastSeen: null,
    } as any);

    if (!user) {
      throw new BadRequestException(
        "Unable to create account.",
      );
    }

    // Policy acceptance records, the promotional-email choice and teen
    // defaults. The account already exists, so a failure here is logged and
    // the Policy Center backfills acceptance from the fields above.
    let records = { acceptances: 0, marketingEmails: false, teenDefaults: false };
    try {
      records = await recordRegistration(this.connection, {
        userId: String(user._id),
        policies: acceptedVersions,
        acceptedAt,
        countryCode: normalizedCountryCode,
        ageGroup: age.ageGroup,
        marketingEmails: consent.marketingEmails === true,
      });
    } catch (error) {
      this.logger.error(`Registration records failed for ${String(user._id)}: ${String(error)}`);
    }

    const publicFockisId =
      user.fockisId && user.callingCode
        ? formatPublicFockisId(
            user.fockisId,
            user.callingCode,
          )
        : null;

    return {
      message: "User created successfully.",
      user: {
        _id: user._id,
        id: user._id,
        username: user.username,
        email: user.email,
        firstName: user.firstName || "",
        lastName: user.lastName || "",
        fockisId: user.fockisId,
        countryCode: user.countryCode,
        callingCode: user.callingCode,
        publicFockisId,
        role: user.role || "user",
        isActive: user.isActive,
        mustChangePassword: Boolean(
          user.mustChangePassword,
        ),
        ageGroup: age.ageGroup,
      },
      policiesAccepted: records.acceptances,
      marketingEmails: records.marketingEmails,
    };
  }
}
