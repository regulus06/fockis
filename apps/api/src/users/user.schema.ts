import {

  Prop,

  Schema,

  SchemaFactory,

} from "@nestjs/mongoose";

import {

  HydratedDocument,

  Types,

} from "mongoose";

// ============================================================

// USER DOCUMENT TYPE

// ============================================================

export type UserDocument = HydratedDocument<User>;

// ============================================================

// USER SCHEMA

// ============================================================

@Schema({

  timestamps: true,

})

export class User {

  // ============================================================

  // BASIC ACCOUNT

  // ============================================================

  @Prop({

    required: true,

    trim: true,

  })

  username!: string;

  // ============================================================

  // FOCKIS ID

  // ============================================================

  /**

   \* Permanent internal Fockis identity.

   \*

   \* Format:

   \* FK + 6 uppercase characters

   \*

   \* Example:

   \* FK7Q2M8A

   \*

   \* IMPORTANT:

   \* This value is the globally unique identity.

   \*

   \* It does NOT contain the country/calling code.

   \*

   \* Public identity is generated from:

   \*

   \* callingCode + "-" + fockisId

   \*

   \* Example:

   \* +509-FK7Q2M8A

   */

  @Prop({

    type: String,

    required: false,

    unique: true,

    sparse: true,

    uppercase: true,

    trim: true,

    minlength: 8,

    maxlength: 8,

    match: /^FK[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/,

    index: true,

  })

  fockisId?: string;

  // ============================================================

  // FOCKIS COUNTRY

  // ============================================================

  /**

   \* ISO 3166-1 alpha-2 country code.

   \*

   \* Examples:

   \* US = United States

   \* HT = Haiti

   \* DO = Dominican Republic

   \* CA = Canada

   \* FR = France

   \*

   \* This is NOT a phone number.

   \*

   \* New accounts should provide this during registration.

   \*

   \* required:false is intentional for backward compatibility

   \* with existing/test accounts created before country support.

   */

  @Prop({

    type: String,

    required: false,

    uppercase: true,

    trim: true,

    minlength: 2,

    maxlength: 2,

    match: /^[A-Z]{2}$/,

    index: true,

  })

  countryCode?: string;

  // ============================================================

  // FOCKIS CALLING CODE

  // ============================================================

  /**

   \* International calling code associated with countryCode.

   \*

   \* Examples:

   \* US -> +1

   \* HT -> +509

   \* DO -> +1

   \* CA -> +1

   \* FR -> +33

   \*

   \* IMPORTANT:

   \*

   \* This is NOT the user's phone number.

   \*

   \* Multiple countries/territories can share

   \* the same calling code.

   \*

   \* Therefore callingCode is NOT unique.

   \*

   \* The backend determines this value from

   \* countryCode. It should not be trusted from

   \* the frontend.

   \*

   \* required:false is intentional for backward compatibility

   \* with existing/test accounts created before country support.

   */

  @Prop({

    type: String,

    required: false,

    trim: true,

    match: /^\+[1-9]\d{0,14}$/,

    index: true,

  })

  callingCode?: string;

  // ============================================================

  // FOCKIS ID ACCESS / PAYMENT

  // ============================================================

  /**

   \* Whether the user has paid for Fockis ID access.

   */

  @Prop({

    type: Boolean,

    default: false,

    index: true,

  })

  fockisIdAccessPaid!: boolean;

  /**

   \* Date/time when Fockis ID access was successfully paid.

   */

  @Prop({

    type: Date,

    default: null,

  })

  fockisIdAccessPaidAt!: Date | null;

  /**

   \* Stripe payment identifier associated with

   \* the successful Fockis ID access payment.

   */

  @Prop({

    type: String,

    default: null,

    trim: true,

  })

  fockisIdAccessPaymentId!: string | null;

  // ============================================================

  // ============================================================
  // REGISTRATION POLICY CONSENT
  // ============================================================

  @Prop({ type: Boolean, default: false })
  termsAccepted!: boolean;

  @Prop({ type: [String], default: [] })
  acceptedPolicies!: string[];

  @Prop({
    type: String,
    default: "",
    trim: true,
    maxlength: 50,
  })
  policyAcceptanceVersion!: string;

  @Prop({ type: Date, default: null })
  policyAcceptedAt!: Date | null;

  // ============================================================
  // AGE ASSURANCE (Settings → Age Assurance)
  // The date of birth itself is birthDate (YYYY-MM-DD). Users can't edit
  // it from their profile; changes go through a reviewed correction.
  // ============================================================

  @Prop({ type: Object, default: null })
  ageAssurance!: {
    status: string;
    method: string;
    ageGroup: string;
    minimumAge: number;
    recordedAt: Date;
    verifiedAt: Date | null;
  } | null;

  // ============================================================
  // SOCIAL SIGN-IN (Apple, Google, Microsoft)
  // Provider subject IDs linked by the account owner. No provider tokens
  // or passwords are stored.
  // ============================================================

  @Prop({ type: Object, default: null })
  socialAccounts!: Partial<Record<"apple" | "google" | "microsoft", { subject: string; email: string; linkedAt: Date }>> | null;

  // EMAIL / PASSWORD

  // ============================================================

  @Prop({

    required: true,

    unique: true,

    index: true,

    lowercase: true,

    trim: true,

  })

  email!: string;

  // ============================================================

  // EMAIL CHANGE VERIFICATION

  // ============================================================

  @Prop({

    type: String,

    default: null,

    lowercase: true,

    trim: true,

  })

  pendingEmail!: string | null;

  @Prop({

    type: String,

    default: null,

    select: false,

  })

  emailChangeCodeHash!: string | null;

  @Prop({

    type: Date,

    default: null,

  })

  emailChangeExpiresAt!: Date | null;

  @Prop({

    type: Date,

    default: null,

  })

  emailChangeLastRequestedAt!: Date | null;

  @Prop({

    type: Number,

    default: 0,

    min: 0,

  })

  emailChangeAttempts!: number;

  /** When the email address last changed (recent changes are not trusted for verification). */
  @Prop({ type: Date, default: null })
  emailChangedAt!: Date | null;

  /** When two-factor was last turned on (recent enrollment is not trusted for verification). */
  @Prop({ type: Date, default: null })
  mfaEnabledAt!: Date | null;

  @Prop({

    required: true,

  })

  password!: string;

  // ============================================================

  // PASSWORD SECURITY

  // ============================================================

  @Prop({

    type: Boolean,

    default: false,

    index: true,

  })

  mustChangePassword!: boolean;

  @Prop({

    type: [String],

    default: [],

  })

  passwordHistory!: string[];

  @Prop({

    type: Date,

    default: null,

  })

  passwordChangedAt!: Date | null;

  @Prop({

    type: Boolean,

    default: false,

  })

  passwordResetByAdmin!: boolean;

  // ============================================================

  // MULTI-FACTOR AUTHENTICATION (MFA)

  // ============================================================

  /** Whether MFA has been enabled and verified. */

  @Prop({

    type: Boolean,

    default: false,

    index: true,

  })

  mfaEnabled!: boolean;

  /** Whether backend security policy requires MFA. */

  @Prop({

    type: Boolean,

    default: false,

    index: true,

  })

  mfaRequired!: boolean;

  /** TOTP secret; excluded from normal Mongoose queries. */

  @Prop({

    type: String,

    default: null,

    select: false,

  })

  mfaSecret!: string | null;

  /** Date/time when MFA setup was successfully verified. */

  @Prop({

    type: Date,

    default: null,

  })

  mfaVerifiedAt!: Date | null;

  /** Hashed one-time recovery codes; excluded from normal queries. */

  @Prop({

    type: [String],

    default: [],

    select: false,

  })

  mfaRecoveryCodes!: string[];

  /** Date/time when the current recovery codes were generated. */

  @Prop({

    type: Date,

    default: null,

  })

  mfaRecoveryCodesGeneratedAt!: Date | null;

  // ============================================================

  // LOGIN SECURITY / ACCOUNT LOCKOUT

  // ============================================================

  @Prop({

    type: Number,

    default: 0,

    min: 0,

    index: true,

  })

  failedLoginAttempts!: number;

  @Prop({

    type: Date,

    default: null,

  })

  lastFailedLoginAt!: Date | null;

  @Prop({

    type: Date,

    default: null,

    index: true,

  })

  lockedUntil!: Date | null;

  @Prop({

    type: Number,

    default: 0,

    min: 0,

  })

  lockoutCount!: number;

  /**
   * Access tokens issued before this time are rejected (session revocation
   * after password/security changes or an administrator action).
   */
  @Prop({
    type: Date,
    default: null,
  })
  sessionsRevokedAt!: Date | null;

  /** Issue time (JWT iat) of the session kept signed in at revocation. */
  @Prop({
    type: Number,
    default: null,
  })
  sessionRevocationExemptIat!: number | null;

  /** Last password-reset email (password reset protection cooldown). */
  @Prop({
    type: Date,
    default: null,
  })
  passwordResetRequestedAt!: Date | null;

  @Prop({

    type: Date,

    default: null,

  })

  lastLoginAt!: Date | null;

  @Prop({

    type: String,

    default: null,

  })

  lastLoginIp!: string | null;

  @Prop({

    type: String,

    default: null,

  })

  lastLoginUserAgent!: string | null;

  // ============================================================

  // ACCOUNT ACTIVITY

  // ============================================================

  @Prop({

    type: Date,

    default: null,

    index: true,

  })

  lastActiveAt!: Date | null;

  @Prop({

    type: Boolean,

    default: false,

  })

  online!: boolean;

  @Prop({

    type: Date,

    default: null,

  })

  lastSeen!: Date | null;

  // ============================================================

  // PASSWORD RESET

  // ============================================================

  @Prop({

    type: String,

    default: null,

  })

  resetPasswordToken!: string | null;

  @Prop({

    type: Date,

    default: null,

  })

  resetPasswordExpires!: Date | null;

  // ============================================================

  // PROFILE

  // ============================================================

  @Prop({

    type: String,

    default: "",

  })

  firstName!: string;

  @Prop({

    type: String,

    default: "",

  })

  lastName!: string;

  @Prop({

    type: String,

    default: "",

  })

  bio!: string;

  @Prop({

    type: String,

    default: "",

  })

  location!: string;

  @Prop({

    type: String,

    default: "",

  })

  website!: string;

  /**

   \* Existing phone field.

   \*

   \* This remains separate from Fockis ID.

   \*

   \* Fockis registration does NOT require

   \* a phone number.

   */

  @Prop({

    type: String,

    default: "",

  })

  phone!: string;

  @Prop({

    type: String,

    default: "",

  })

  profilePicture!: string;

  @Prop({

    type: String,

    default: "",

  })

  coverPhoto!: string;

  @Prop({

    type: String,

    default: "",

  })

  gender!: string;

  @Prop({

    type: String,

    default: "",

  })

  birthDate!: string;

  // ============================================================

  // SOCIAL

  // ============================================================

  @Prop({

    type: [String],

    default: [],

  })

  followers!: string[];

  @Prop({

    type: [String],

    default: [],

  })

  following!: string[];

  @Prop({

    type: Number,

    default: 0,

  })

  followersCount!: number;

  @Prop({

    type: Number,

    default: 0,

  })

  followingCount!: number;

  @Prop({

    type: [String],

    default: [],

  })

  friends!: string[];

  @Prop({

    type: Number,

    default: 0,

  })

  friendsCount!: number;

  // ============================================================

  // RBAC / ADMIN PERMISSIONS

  // ============================================================

  /**

   \* Permanent Fockis system role.

   \*

   \* These are the only permanent system roles:

   \*

   \* user

   \* moderator

   \* admin

   \* super_admin

   \*

   \* Custom administrative roles must NOT be stored here.

   \* Custom roles use adminRoleId below.

   */

  @Prop({

    type: String,

    default: "user",

    enum: [

      "user",

      "moderator",

      "admin",

      "super_admin",

    ],

  })

  role!: string;

  /**

   \* Custom administrative role assigned to this user.

   \*

   \* References the AdminRole collection.

   \*

   \* Examples:

   \*

   \* Real Estate Agent

   \* Career Recruiter

   \* Marketplace Moderator

   \* Marketing Analyst

   \* Finance Analyst

   \* Academy Instructor

   \* Travel Partner Manager

   \* Content Moderator

   \* Support Agent

   \*

   \* This is intentionally separate from the permanent

   \* system role above.

   */

  @Prop({

    type: Types.ObjectId,

    ref: "AdminRole",

    default: null,

    index: true,

  })

  adminRoleId!: Types.ObjectId | null;

  /**

   \* Direct permissions assigned to the user.

   \*

   \* These can continue to be used by the existing

   \* permission system.

   */

  @Prop({

    type: [String],

    default: [],

  })

  permissions!: string[];

  // ============================================================

  // ACCOUNT TYPE

  // ============================================================

  @Prop({

    type: String,

    default: "user",

    enum: [

      "user",

      "seller",

      "business",

    ],

  })

  accountType!: string;

  // ============================================================

  // ACCOUNT STATUS

  // ============================================================

  @Prop({

    type: Boolean,

    default: false,

  })

  verified!: boolean;

  @Prop({

    type: Boolean,

    default: true,

    index: true,

  })

  isActive!: boolean;

  @Prop({

    type: Boolean,

    default: false,

  })

  isPrivate!: boolean;

  // ============================================================

  // SELLER INFORMATION

  // ============================================================

  @Prop({

    type: Boolean,

    default: false,

  })

  sellerApproved!: boolean;

  @Prop({

    type: String,

    default: "",

  })

  storeName!: string;

  @Prop({

    type: String,

    default: "",

  })

  storeDescription!: string;

  // ============================================================

  // USER STATS

  // ============================================================

  @Prop({

    type: Number,

    default: 0,

  })

  postsCount!: number;

  @Prop({

    type: Number,

    default: 0,

  })

  likesReceived!: number;

  // ============================================================

  // PREMIUM / SUBSCRIPTION

  // ============================================================

  @Prop({

    type: Boolean,

    default: false,

  })

  premium!: boolean;

  @Prop({

    type: String,

    default: "",

  })

  subscriptionType!: string;

  @Prop({

    type: Date,

    default: null,

  })

  subscriptionExpiresAt!: Date | null;

}

// ============================================================

// CREATE SCHEMA

// ============================================================

export const UserSchema =

  SchemaFactory.createForClass(User);

// ============================================================

// SEARCH INDEXES

// ============================================================

UserSchema.index({

  username: 1,

});

UserSchema.index({

  firstName: 1,

  lastName: 1,

});

UserSchema.index({

  email: 1,

});

UserSchema.index({

  isActive: 1,

});

UserSchema.index({

  lockedUntil: 1,

});

UserSchema.index({

  failedLoginAttempts: 1,

});

UserSchema.index({

  lastActiveAt: 1,

});

// ============================================================

// FOCKIS ID INDEXES

// ============================================================

UserSchema.index({

  fockisId: 1,

});

UserSchema.index({

  fockisIdAccessPaid: 1,

});

// ============================================================

// FOCKIS COUNTRY INDEXES

// ============================================================

UserSchema.index({

  countryCode: 1,

});

UserSchema.index({

  callingCode: 1,

});

// ============================================================

// FOCKIS PUBLIC ID LOOKUP

// ============================================================

/**

 \* Allows efficient lookup of:

 \*

 \* +509-FK7Q2M8A

 \*

 \* by:

 \*

 \* callingCode + fockisId

 \*

 \* The Fockis ID itself remains globally unique.

 */

UserSchema.index({

  callingCode: 1,

  fockisId: 1,

});

// ============================================================

// CUSTOM ADMIN ROLE INDEX

// ============================================================

/**

 \* Allows efficient lookup of users assigned

 \* to a specific custom administrative role.

 */

UserSchema.index({
  adminRoleId: 1,
});

// Social sign-in lookups by provider subject.
UserSchema.index({ "socialAccounts.google.subject": 1 }, { sparse: true });
UserSchema.index({ "socialAccounts.microsoft.subject": 1 }, { sparse: true });
UserSchema.index({ "socialAccounts.apple.subject": 1 }, { sparse: true });
