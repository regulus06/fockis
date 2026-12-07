import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/mongoose";
import * as bcrypt from "bcryptjs";
import { Connection, Model, Types } from "mongoose";

import {
  AGE_ERROR_MESSAGES,
  BASELINE_MINIMUM_AGE,
  TEEN_PROTECTIONS,
  checkAge,
  maskDateOfBirth,
  rulesFor,
  type AssuranceMethod,
  type AssuranceStatus,
} from "../../age-assurance/age.rules";
import { AddDateOfBirthDto, AgeCorrectionDto } from "../dto/policy.dto";
import { UserDataRequest, UserDataRequestDocument } from "../schemas/policy.schemas";
import { applyDateOfBirth } from "../age-records";
import { DataRequestsService } from "./data-requests.service";
import { PolicyAuditService } from "./policy-audit.service";
import { PolicyCommonService } from "./policy-common.service";
import { UserActivityService } from "./user-activity.service";

/**
 * Settings → Age Assurance for the signed-in user. Every method works on the
 * caller's own account only; the user ID always comes from the token.
 */
@Injectable()
export class AgeAssuranceService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(UserDataRequest.name) private readonly requests: Model<UserDataRequestDocument>,
    private readonly dataRequests: DataRequestsService,
    private readonly common: PolicyCommonService,
    private readonly audit: PolicyAuditService,
    private readonly activity: UserActivityService,
  ) {}

  private async account(userId: string, fields = "birthDate countryCode ageAssurance") {
    if (!Types.ObjectId.isValid(userId) || !this.common.users) throw new NotFoundException("Account not found.");
    const u: any = await this.common.users.findById(userId).select(fields).lean().exec();
    if (!u) throw new NotFoundException("Account not found.");
    return u;
  }

  /**
   * Older accounts may have a profile date of birth but no age record. The
   * first time Settings is opened, that date is recorded as self-declared
   * (nothing is overwritten and no date is invented).
   */
  private async migrateProfileDate(userId: string, u: any) {
    if (u.ageAssurance) return u.ageAssurance;
    const check = checkAge(u.birthDate, u.countryCode);
    if (!check.valid) return null;
    const record = {
      status: (check.eligible ? "self_declared" : "additional_verification_required") as AssuranceStatus,
      method: "self_declared_profile" as AssuranceMethod,
      ageGroup: check.ageGroup,
      minimumAge: check.minimumAge,
      recordedAt: new Date(),
      verifiedAt: null,
    };
    await this.common.users.updateOne({ _id: new Types.ObjectId(userId), ageAssurance: null }, { $set: { ageAssurance: record } }).exec();
    return record;
  }

  private async supervisedNow(userId: string) {
    const Link = this.common.model("FockisFamilyLink");
    if (!Link || !Types.ObjectId.isValid(userId)) return false;
    return Boolean(await Link.exists({ teenId: new Types.ObjectId(userId), status: "active" }));
  }

  async status(userId: string) {
    const u = await this.account(userId);
    const record = await this.migrateProfileDate(userId, u);
    const check = checkAge(u.birthDate, u.countryCode);
    const rules = rulesFor(u.countryCode);
    const ageGroup = check.valid ? check.ageGroup : "unknown";
    const [open, last] = await Promise.all([
      this.requests.findOne({ userId, type: "correction", field: "birth_date", status: { $in: ["pending", "processing"] } }).sort({ createdAt: -1 }).lean().exec(),
      this.requests.findOne({ userId, type: "correction", field: "birth_date", status: { $in: ["completed", "rejected"] } }).sort({ completedAt: -1 }).lean().exec(),
    ]);
    return {
      dateOfBirthOnRecord: check.valid,
      maskedDateOfBirth: check.valid ? maskDateOfBirth(u.birthDate) : "",
      ageGroup,
      eligibility: !check.valid ? "unknown" : check.eligible ? "eligible" : "not_eligible",
      minimumAge: rules.minimumAge,
      adultAge: rules.adultAge,
      baselineMinimumAge: BASELINE_MINIMUM_AGE,
      // A date of birth that is on record but has no age record yet counts as self-declared.
      status: (check.valid ? record?.status ?? "self_declared" : "not_provided") as AssuranceStatus,
      method: (check.valid ? record?.method ?? "self_declared" : "none") as AssuranceMethod,
      independentlyVerified: record?.status === "verified",
      recordedAt: record?.recordedAt ?? null,
      protections: ageGroup === "teen" ? [...TEEN_PROTECTIONS] : [],
      // Family & Parental Management (Settings → Family). Only real links count.
      supervision: { available: true, status: ageGroup === "teen" ? ((await this.supervisedNow(userId)) ? "active" : "none") : "not_applicable" },
      pendingCorrection: open ? { number: open.number, status: open.status, createdAt: open.createdAt } : null,
      lastCorrection: last ? { number: last.number, status: last.status, response: last.response ?? "", completedAt: last.completedAt ?? null } : null,
      canAddDateOfBirth: !check.valid,
      canRequestCorrection: check.valid && !open,
    };
  }

  /** Older accounts without a date of birth can add one once. Later changes need a reviewed correction. */
  async addDateOfBirth(userId: string, dto: AddDateOfBirthDto, context: Record<string, unknown>) {
    const u = await this.account(userId);
    if (checkAge(u.birthDate, u.countryCode).valid) throw new ConflictException("Your date of birth is already on record. Request a correction instead.");
    const check = checkAge(dto.dateOfBirth, u.countryCode);
    if (!check.valid) throw new BadRequestException(AGE_ERROR_MESSAGES[check.reason]);
    const result = await applyDateOfBirth(this.connection, userId, dto.dateOfBirth, "self_declared");
    await this.audit.record({ actorId: userId, actorRole: "user", action: "age_dob_added", targetType: "user", targetId: userId, targetLabel: "Date of birth added", summary: `Age group: ${result.ageGroup}`, context, sensitive: true });
    await this.activity.add(userId, "age_updated", "Date of birth added", "Your age information was recorded.");
    if (!result.eligible) {
      const staff = await this.common.staffWith("policy.acceptance.view");
      await this.common.notify(staff, "Age review needed", "An existing account recorded a date of birth under the minimum age.", "/admin/policy-compliance/acceptance?tab=requests", userId, "age_review");
    }
    return this.status(userId);
  }

  /**
   * A date-of-birth change goes to staff as a correction request. The user
   * confirms with their password; the new date is applied only when staff
   * complete the request.
   */
  async requestCorrection(userId: string, dto: AgeCorrectionDto, context: Record<string, unknown>) {
    const u = await this.account(userId, "birthDate countryCode ageAssurance password");
    if (!checkAge(u.birthDate, u.countryCode).valid) throw new BadRequestException("Add your date of birth first.");
    const ok = typeof u.password === "string" && u.password ? await bcrypt.compare(String(dto.currentPassword), u.password) : false;
    if (!ok) {
      await this.audit.record({ actorId: userId, actorRole: "user", action: "age_correction_reauth_failed", targetType: "user", targetId: userId, targetLabel: "Date of birth correction", summary: "Wrong password", context, sensitive: true });
      throw new BadRequestException("Current password is incorrect.");
    }
    const check = checkAge(dto.dateOfBirth, u.countryCode);
    if (!check.valid) throw new BadRequestException(AGE_ERROR_MESSAGES[check.reason]);
    if (check.dateOfBirth === String(u.birthDate)) throw new BadRequestException("That is already your date of birth on record.");
    const open = await this.requests.exists({ userId, type: "correction", field: "birth_date", status: { $in: ["pending", "processing"] } });
    if (open) throw new ConflictException("You already have a date of birth correction under review.");
    const details = `Date of birth correction requested from Settings → Age Assurance. Requested date of birth: ${check.dateOfBirth}. Reason: ${dto.reason}`;
    await this.dataRequests.requestCorrection(userId, { field: "birth_date", details }, check.dateOfBirth);
    await this.audit.record({ actorId: userId, actorRole: "user", action: "age_correction_requested", targetType: "user", targetId: userId, targetLabel: "Date of birth correction", summary: `Requested age group: ${check.ageGroup}`, context, sensitive: true });
    return this.status(userId);
  }
}
