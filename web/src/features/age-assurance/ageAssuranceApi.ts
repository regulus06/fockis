import api from "../../api/api";

export type AgeGroup = "under_minimum" | "teen" | "adult" | "unknown";

export interface AgeAssuranceStatus {
  dateOfBirthOnRecord: boolean;
  maskedDateOfBirth: string;
  ageGroup: AgeGroup;
  eligibility: "eligible" | "not_eligible" | "unknown";
  minimumAge: number;
  adultAge: number;
  baselineMinimumAge: number;
  status: "not_provided" | "self_declared" | "eligibility_determined" | "additional_verification_required" | "verified";
  method: "none" | "self_declared" | "self_declared_profile" | "staff_reviewed_correction";
  independentlyVerified: boolean;
  recordedAt: string | null;
  protections: string[];
  supervision: { available: boolean; status: string };
  pendingCorrection: { number: string; status: string; createdAt: string } | null;
  lastCorrection: { number: string; status: "completed" | "rejected"; response: string; completedAt: string | null } | null;
  canAddDateOfBirth: boolean;
  canRequestCorrection: boolean;
}

/** Settings → Age Assurance (own account only). */
export const ageAssuranceApi = {
  status: async () => (await api.get<AgeAssuranceStatus>("/age-assurance/me")).data,
  addDateOfBirth: async (dateOfBirth: string) => (await api.post<AgeAssuranceStatus>("/age-assurance/date-of-birth", { dateOfBirth })).data,
  requestCorrection: async (body: { dateOfBirth: string; reason: string; currentPassword: string }) => (await api.post<AgeAssuranceStatus>("/age-assurance/correction", body)).data,
};
