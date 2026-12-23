// Type declarations for shared/domain.js so the React (TypeScript) apps can
// consume the same domain model as the server.

export interface Plan {
  id: 'basic' | 'standard' | 'advanced' | string;
  name: string;
  pricePerStudentTerm: number;
  annualPricePerStudent: number;
  currency: string;
  modules: string[];
}

export interface SubscriptionQuote {
  plan: string;
  billing: 'termly' | 'annual';
  pricePerStudentTerm: number;
  pricePerStudentYear: number;
  currency: string;
  studentCount: number;
  amount: number;
  termAmount?: number;
  listAmount?: number;
  discountPercent?: number;
  discount?: number;
}

export interface OfflinePolicy {
  graceDays: number;
  allowReadOnlyAfterExpiry: boolean;
  offlineSessionDays: number;
}

export interface EntitlementSnapshot {
  version: number;
  tenantId: string;
  subscriptionId: string;
  plan: string;
  planName: string;
  modules: string[];
  offlineModules: string[];
  status: string;
  effectiveAt: string;
  expiresAt: string;
  pricePerStudentTerm: number;
  currency: string;
  studentCount: number;
  offlinePolicy: OfflinePolicy;
  issuedAt: string;
  authority: string;
}

export interface SignedSnapshot {
  payload: string;
  signature: string;
  keyId: string;
  algorithm: string;
  publicKey: string;
}

export type EntitlementState = 'active' | 'grace' | 'expired' | 'pending' | 'suspended' | 'invalid';
export type SyncState = 'pending' | 'processing' | 'synchronized' | 'failed' | 'conflict' | 'requires_review';

export const PLATFORM: { name: string; owner: string; version: string; minDesktopVersion: string; currency: string };
export const MODULES: string[];
export const OFFLINE_CAPABLE_MODULES: string[];
export const ONLINE_ONLY_MODULES: string[];
export const TERMS_PER_YEAR: number;
export const ANNUAL_PREPAY_DISCOUNT_PERCENT: number;
export const PLANS: Record<string, Plan>;
export const PLAN_IDS: string[];
export const LEGACY_PLAN_MAP: Record<string, string>;
export const DEFAULT_OFFLINE_POLICY: OfflinePolicy;
export function canonicalPlanId(planId: string): string;
export function planById(planId: string): Plan | null;
export function modulesForPlan(planId: string): string[];
export function offlineModulesForPlan(planId: string): string[];
export function quoteSubscription(planId: string, studentCount: number, opts?: { billing?: 'termly' | 'annual'; discountPercent?: number }): SubscriptionQuote | null;
export function entitlementState(snapshot: EntitlementSnapshot, at?: Date | string, policy?: OfflinePolicy): EntitlementState;
export function canWriteWithEntitlement(state: EntitlementState, policy?: OfflinePolicy): boolean;
export function graceDaysRemaining(snapshot: EntitlementSnapshot, at?: Date | string, policy?: OfflinePolicy): number;
export const INSTITUTION_TYPES: Record<string, { label: string; levels: string[]; departments: string[] }>;
export function institutionTypeInfo(type: string): { label: string; levels: string[]; departments: string[] };
export function defaultDepartments(type: string): string[];
export interface CountryProfile {
  code: string; name: string; currency: string; educationSystem: string;
  termsPerYear: number; termNames: string[]; academicYearPattern: string;
  curricula: string[];
  gradingSchemes: Array<{ id: string; name: string; type: string; bands: Array<{ grade: string; min: number; max: number; points: number }> }>;
  staffDesignations: string[];
}
export const COUNTRIES: Record<string, CountryProfile>;
export const COUNTRY_CODES: string[];
export function countryProfile(code: string): CountryProfile;
export function gradeFor(scheme: { bands?: Array<{ grade: string; min: number; max: number; points: number }> } | null | undefined, score: number): string;
export const ENTITY_MODULES: Record<string, string>;
export interface EntityRule {
  fields: Record<string, 'string' | 'number' | 'array'>;
  required: string[];
  enum?: Record<string, string[]>;
  merge: 'auto_disjoint' | 'never' | 'version_only' | 'server_authoritative';
  sensitive?: string[];
  unique?: string[];
  financial?: boolean;
  offlineCreate: boolean;
  offlineUpdate: boolean;
}
export const ENTITY_RULES: Record<string, EntityRule>;
export const SYNC_PUSH_ENTITIES: string[];
export function validateEntityPayload(entityType: string, payload: unknown, opts?: { partial?: boolean; operation?: string }): { ok: boolean; value?: Record<string, any>; error?: string; code?: string };
export function diffFields(base: unknown, next: unknown): string[];
export function decideConflict(entityType: string, input: { base: Record<string, any> | null; local: Record<string, any>; server: Record<string, any> }): { action: 'apply' | 'merge' | 'conflict' | 'duplicate'; payload?: Record<string, any>; fields?: string[]; reason?: string };
export function makeReceiptNo(deviceCode: string, seq: number): string;

export const EXAM_BODIES: Record<string, { name: string; exams: Record<string, { label: string; level: string; pattern?: RegExp }> }>;

export function examBodies(): string[];

export function examTypesForBody(body: string): string[];

export function isValidIndexNumber(body: string, examType: string, indexNumber: string): boolean;
