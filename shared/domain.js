// Shared domain rules for Big Schools. Used by the online server (JS) and the
// React web/desktop applications (through the .d.ts typings). Keep this file
// free of Node-only or browser-only imports so one model serves both worlds.

export const PLATFORM = {
  name: 'Big Schools',
  owner: 'Aidomex Group Ltd',
  version: '2.0.0',
  minDesktopVersion: '2.0.0',
  currency: 'UGX',
};

export const MODULES = [
  'students',
  'staff',
  'attendance',
  'assessments',
  'reports',
  'fees',
  'timetable',
  'library',
  'admissions',
  'elearning',
  'transport',
  'analytics',
  'sms',
  'whatsapp',
  'gateway',
];

// Modules that can still work from the local SQLite cache when offline.
export const OFFLINE_CAPABLE_MODULES = [
  'students',
  'staff',
  'attendance',
  'assessments',
  'reports',
  'fees',
];

// Online-only modules. Offline clients must show a pending/unavailable state.
export const ONLINE_ONLY_MODULES = [
  'admissions', 'finance', 'communications', 'timetable', 'library', 'grading', 'analytics', 'lms',
  'transport', 'elearning', 'sms', 'whatsapp', 'gateway', 'platform', 'workforce', 'school_email',
];

// Three commercial packages: per active student, per term (3 terms per year).
// Annual list price is 3 terms; annual prepayment receives a discount.
export const TERMS_PER_YEAR = 3;
export const ANNUAL_PREPAY_DISCOUNT_PERCENT = 5;

export const PLANS = {
  basic: {
    id: 'basic',
    name: 'Basic',
    pricePerStudentTerm: 350,
    annualPricePerStudent: 1050,
    currency: 'UGX',
    modules: ['students', 'staff', 'attendance', 'assessments', 'reports', 'fees'],
  },
  standard: {
    id: 'standard',
    name: 'Standard',
    pricePerStudentTerm: 700,
    annualPricePerStudent: 2100,
    currency: 'UGX',
    modules: [
      'students', 'staff', 'attendance', 'assessments', 'reports', 'fees',
      'admissions', 'grading', 'finance', 'communications', 'school_email',
    ],
  },
  advanced: {
    id: 'advanced',
    name: 'Advanced',
    pricePerStudentTerm: 1000,
    annualPricePerStudent: 3000,
    currency: 'UGX',
    modules: [...MODULES],
  },
};

export const PLAN_IDS = Object.keys(PLANS);

// Legacy plan ids used before the per-student packages were introduced.
export const LEGACY_PLAN_MAP = {
  plan_starter: 'basic',
  plan_growth: 'standard',
  plan_enterprise: 'advanced',
  plan_basic: 'basic',
  plan_standard: 'standard',
  plan_advanced: 'advanced',
};

export const DEFAULT_OFFLINE_POLICY = {
  graceDays: 14,
  allowReadOnlyAfterExpiry: true,
  offlineSessionDays: 14,
};

export function canonicalPlanId(planId) {
  return LEGACY_PLAN_MAP[planId] || (PLANS[planId] ? planId : '');
}

export function planById(planId) {
  return PLANS[canonicalPlanId(planId)] || null;
}

export function modulesForPlan(planId) {
  const plan = planById(planId);
  return plan ? [...plan.modules] : [];
}

export function offlineModulesForPlan(planId) {
  const enabled = new Set(modulesForPlan(planId));
  return OFFLINE_CAPABLE_MODULES.filter((m) => enabled.has(m));
}

export function quoteSubscription(planId, studentCount, opts = {}) {
  const plan = planById(planId);
  if (!plan) return null;
  const count = Math.max(0, Math.floor(Number(studentCount) || 0));
  const billing = opts.billing === 'annual' ? 'annual' : 'termly';
  if (billing === 'annual') {
    const listAmount = count * plan.annualPricePerStudent;
    const discountPercent = opts.discountPercent !== undefined ? Math.max(0, Math.min(100, Number(opts.discountPercent) || 0)) : ANNUAL_PREPAY_DISCOUNT_PERCENT;
    const discount = Math.round(listAmount * discountPercent / 100);
    return {
      plan: plan.id,
      billing,
      pricePerStudentTerm: plan.pricePerStudentTerm,
      pricePerStudentYear: plan.annualPricePerStudent,
      currency: plan.currency,
      studentCount: count,
      termAmount: count * plan.pricePerStudentTerm,
      listAmount,
      discountPercent,
      discount,
      amount: listAmount - discount,
    };
  }
  return {
    plan: plan.id,
    billing,
    pricePerStudentTerm: plan.pricePerStudentTerm,
    pricePerStudentYear: plan.annualPricePerStudent,
    currency: plan.currency,
    studentCount: count,
    amount: count * plan.pricePerStudentTerm,
  };
}

// Central entitlement state evaluated against a supplied clock. Used by both
// the server (authoritative) and the desktop (using its cached verified snapshot).
export function entitlementState(snapshot, at = new Date(), policy = DEFAULT_OFFLINE_POLICY) {
  const nowMs = new Date(at).getTime();
  const effectiveMs = new Date(snapshot.effectiveAt).getTime();
  const expiryMs = new Date(snapshot.expiresAt).getTime();
  if (!Number.isFinite(effectiveMs) || !Number.isFinite(expiryMs)) return 'invalid';
  if (snapshot.status === 'suspended' || snapshot.status === 'cancelled') return 'suspended';
  if (nowMs < effectiveMs) return 'pending';
  if (nowMs <= expiryMs) return snapshot.status === 'pending' ? 'pending' : 'active';
  const graceMs = Math.max(0, Number(policy.graceDays) || 0) * 24 * 3600 * 1000;
  if (nowMs <= expiryMs + graceMs) return 'grace';
  return 'expired';
}

// Active + grace can write. After expiry: read-only when policy allows it.
export function canWriteWithEntitlement(state, policy = DEFAULT_OFFLINE_POLICY) {
  if (state === 'active') return true;
  if (state === 'grace') return true;
  return false;
}

export function graceDaysRemaining(snapshot, at = new Date(), policy = DEFAULT_OFFLINE_POLICY) {
  const nowMs = new Date(at).getTime();
  const expiryMs = new Date(snapshot.expiresAt).getTime();
  const endMs = expiryMs + Math.max(0, Number(policy.graceDays) || 0) * 24 * 3600 * 1000;
  if (nowMs <= expiryMs) return 0;
  return Math.max(0, Math.ceil((endMs - nowMs) / (24 * 3600 * 1000)));
}

export const INSTITUTION_TYPES = {
  nursery: {
    label: 'Nursery / Pre-primary',
    levels: ['Baby Class', 'Middle Class', 'Top Class'],
    departments: ['Early Childhood Care', 'Co-Curricular', 'Administration'],
  },
  primary: {
    label: 'Primary School',
    levels: ['Primary 1', 'Primary 2', 'Primary 3', 'Primary 4', 'Primary 5', 'Primary 6', 'Primary 7'],
    departments: ['Lower Primary', 'Upper Primary', 'Co-Curricular', 'Administration'],
  },
  secondary: {
    label: 'Secondary School',
    levels: ['Senior 1', 'Senior 2', 'Senior 3', 'Senior 4', 'Senior 5', 'Senior 6'],
    departments: ['Sciences', 'Humanities', 'Languages', 'Mathematics', 'Co-Curricular', 'Administration'],
  },
  vocational: {
    label: 'Vocational / Technical Institute',
    levels: ['Certificate I', 'Certificate II', 'Diploma Year 1', 'Diploma Year 2'],
    departments: ['Technical Trades', 'Business Studies', 'ICT', 'Workshop Practice', 'Administration'],
  },
  tertiary: {
    label: 'College / University',
    levels: ['Year 1', 'Year 2', 'Year 3', 'Year 4'],
    departments: ['Faculty of Science', 'Faculty of Arts', 'Faculty of Business', 'ICT', 'Research', 'Administration'],
  },
  other: {
    label: 'Other Institution',
    levels: [],
    departments: ['Academics', 'Administration'],
  },
};

export function institutionTypeInfo(type) {
  return INSTITUTION_TYPES[type] || INSTITUTION_TYPES.other;
}

export function defaultDepartments(type) {
  return [...institutionTypeInfo(type).departments];
}

// Exam bodies and index number patterns used by Ugandan schools.
export const EXAM_BODIES = {
  UNEB: {
    name: 'Uganda National Examinations Board',
    exams: {
      PLE: { label: 'Primary Leaving Examination', level: 'primary', pattern: /^[0-9]{4}\/[0-9]{3}\/[0-9]{4}$/ },
      UCE: { label: 'Uganda Certificate of Education', level: 'secondary', pattern: /^[0-9]{4}\/[0-9]{3}\/[0-9]{4}$/ },
      UACE: { label: 'Uganda Advanced Certificate of Education', level: 'secondary', pattern: /^[0-9]{4}\/[0-9]{3}\/[0-9]{4}$/ },
    },
  },
};

export function examBodies() {
  return Object.keys(EXAM_BODIES);
}

export function examTypesForBody(body) {
  const b = EXAM_BODIES[body];
  return b ? Object.keys(b.exams) : [];
}

export function isValidIndexNumber(body, examType, indexNumber) {
  const b = EXAM_BODIES[body];
  if (!b) return false;
  const e = b.exams[examType];
  if (!e || !e.pattern) return true;
  return e.pattern.test(String(indexNumber || ''));
}

// Multi-country reference configuration. Global reference data is controlled
// centrally; institutions inherit it but never overwrite it.
export const COUNTRIES = {
  UG: {
    code: 'UG',
    name: 'Uganda',
    currency: 'UGX',
    educationSystem: 'Uganda Education System',
    termsPerYear: 3,
    termNames: ['Term 1', 'Term 2', 'Term 3'],
    academicYearPattern: 'YYYY',
    curricula: ['Ugandan National Curriculum', 'Lower Secondary Competency Based Curriculum', 'TVET Competency Based Curriculum'],
    gradingSchemes: [
      { id: 'ug-secondary', name: 'UNEB Grading (A - F)', type: 'letter', bands: [
        { grade: 'A', min: 80, max: 100, points: 6 }, { grade: 'B', min: 70, max: 79, points: 5 },
        { grade: 'C', min: 60, max: 69, points: 4 }, { grade: 'D', min: 50, max: 59, points: 3 },
        { grade: 'E', min: 40, max: 49, points: 2 }, { grade: 'F', min: 0, max: 39, points: 1 },
      ] },
      { id: 'ug-primary', name: 'PLE Grading (D1 - D4)', type: 'aggregate', bands: [
        { grade: 'D1', min: 90, max: 100, points: 1 }, { grade: 'D2', min: 75, max: 89, points: 2 },
        { grade: 'D3', min: 60, max: 74, points: 3 }, { grade: 'D4', min: 50, max: 59, points: 4 },
        { grade: 'U', min: 0, max: 49, points: 5 },
      ] },
    ],
    staffDesignations: ['Head Teacher', 'Deputy Head Teacher', 'Director of Studies', 'Class Teacher', 'Subject Teacher', 'Bursar', 'Librarian', 'Administrator'],
  },
  KE: {
    code: 'KE',
    name: 'Kenya',
    currency: 'KES',
    educationSystem: 'Competency Based Curriculum (CBC)',
    termsPerYear: 3,
    termNames: ['Term 1', 'Term 2', 'Term 3'],
    academicYearPattern: 'YYYY',
    curricula: ['CBC', '8-4-4'],
    gradingSchemes: [
      { id: 'ke-cbc', name: 'CBC Performance Levels', type: 'level', bands: [
        { grade: 'EE', min: 80, max: 100, points: 4 }, { grade: 'ME', min: 50, max: 79, points: 3 },
        { grade: 'AE', min: 30, max: 49, points: 2 }, { grade: 'BE', min: 0, max: 29, points: 1 },
      ] },
    ],
    staffDesignations: ['Head Teacher', 'Deputy Head Teacher', 'Class Teacher', 'Subject Teacher', 'Bursar', 'Administrator'],
  },
  TZ: {
    code: 'TZ',
    name: 'Tanzania',
    currency: 'TZS',
    educationSystem: 'Tanzania Basic and Secondary Education',
    termsPerYear: 2,
    termNames: ['Term 1', 'Term 2'],
    academicYearPattern: 'YYYY',
    curricula: ['National Curriculum'],
    gradingSchemes: [
      { id: 'tz-letter', name: 'Tanzania Grading (A - F)', type: 'letter', bands: [
        { grade: 'A', min: 81, max: 100, points: 5 }, { grade: 'B', min: 61, max: 80, points: 4 },
        { grade: 'C', min: 41, max: 60, points: 3 }, { grade: 'D', min: 21, max: 40, points: 2 },
        { grade: 'F', min: 0, max: 20, points: 1 },
      ] },
    ],
    staffDesignations: ['Head Teacher', 'Deputy Head Teacher', 'Academic Teacher', 'Discipline Teacher', 'Bursar', 'Administrator'],
  },
  RW: {
    code: 'RW',
    name: 'Rwanda',
    currency: 'RWF',
    educationSystem: 'Competence-Based Curriculum (CBC)',
    termsPerYear: 3,
    termNames: ['Term 1', 'Term 2', 'Term 3'],
    academicYearPattern: 'YYYY',
    curricula: ['Competence-Based Curriculum'],
    gradingSchemes: [
      { id: 'rw-letter', name: 'Rwanda Grading (A - F)', type: 'letter', bands: [
        { grade: 'A', min: 80, max: 100, points: 4 }, { grade: 'B', min: 65, max: 79, points: 3 },
        { grade: 'C', min: 50, max: 64, points: 2 }, { grade: 'D', min: 40, max: 49, points: 1 },
        { grade: 'F', min: 0, max: 39, points: 0 },
      ] },
    ],
    staffDesignations: ['Head Teacher', 'Deputy Head Teacher', 'Teacher', 'Bursar', 'Administrator'],
  },
  NG: {
    code: 'NG',
    name: 'Nigeria',
    currency: 'NGN',
    educationSystem: 'Nigeria Basic and Senior Secondary Education',
    termsPerYear: 3,
    termNames: ['First Term', 'Second Term', 'Third Term'],
    academicYearPattern: 'YYYY',
    curricula: ['National Curriculum'],
    gradingSchemes: [
      { id: 'ng-letter', name: 'WAEC Grading (A1 - F9)', type: 'letter', bands: [
        { grade: 'A1', min: 75, max: 100, points: 9 }, { grade: 'B2', min: 70, max: 74, points: 8 },
        { grade: 'B3', min: 65, max: 69, points: 7 }, { grade: 'C4', min: 60, max: 64, points: 6 },
        { grade: 'C5', min: 55, max: 59, points: 5 }, { grade: 'C6', min: 50, max: 54, points: 4 },
        { grade: 'D7', min: 45, max: 49, points: 3 }, { grade: 'E8', min: 40, max: 44, points: 2 },
        { grade: 'F9', min: 0, max: 39, points: 1 },
      ] },
    ],
    staffDesignations: ['Principal', 'Vice Principal', 'Head of Department', 'Teacher', 'Bursar', 'Administrator'],
  },
};

export const COUNTRY_CODES = Object.keys(COUNTRIES);

export function countryProfile(code) {
  return COUNTRIES[code] || COUNTRIES.UG;
}

export function gradeFor(scheme, score) {
  const value = Number(score);
  if (!scheme || !Array.isArray(scheme.bands) || !Number.isFinite(value)) return '';
  const band = scheme.bands.find((b) => value >= b.min && value <= b.max);
  return band ? band.grade : '';
}

// Module required to push or read each synchronised entity. Entity payloads map
// onto the existing online (D1) tables: students, guardians, attendance,
// assessments + assessment_results, fee_schedules and offline_payment_records.
export const ENTITY_MODULES = {
  student: 'students',
  attendance: 'attendance',
  assessment: 'assessments',
  payment: 'fees',
  fee_item: 'fees',
};

// Entity rules: field allowlist, immutability and conflict behaviour.
export const ENTITY_RULES = {
  student: {
    fields: { admissionNo: 'string', firstName: 'string', lastName: 'string', gender: 'string', dateOfBirth: 'string', className: 'string', guardian: 'string', status: 'string' },
    required: ['firstName', 'lastName'],
    enum: { status: ['active', 'graduated', 'transferred', 'withdrawn'] },
    merge: 'auto_disjoint',
    sensitive: ['admissionNo', 'status', 'guardian', 'firstName', 'lastName'],
    offlineCreate: true,
    offlineUpdate: true,
  },
  attendance: {
    fields: { studentId: 'string', className: 'string', date: 'string', status: 'string' },
    required: ['studentId', 'date', 'status'],
    enum: { status: ['present', 'absent', 'late', 'excused'] },
    merge: 'never',
    unique: ['studentId', 'date'],
    offlineCreate: true,
    offlineUpdate: true,
  },
  assessment: {
    fields: { studentId: 'string', subject: 'string', academicYear: 'string', term: 'string', title: 'string', score: 'number', maxScore: 'number', grade: 'string' },
    required: ['studentId', 'subject', 'title'],
    merge: 'never',
    offlineCreate: true,
    offlineUpdate: true,
  },
  payment: {
    fields: { studentId: 'string', amount: 'number', currency: 'string', method: 'string', reference: 'string', status: 'string', receiptNo: 'string' },
    required: ['studentId', 'amount', 'method'],
    merge: 'never',
    financial: true,
    offlineCreate: true,
    offlineUpdate: false, // offline clients create provisional payments; changes happen by reconciliation
  },
  fee_item: {
    fields: { className: 'string', name: 'string', amount: 'number', currency: 'string', term: 'string', academicYear: 'string' },
    required: ['className', 'name', 'amount'],
    merge: 'version_only',
    offlineCreate: false,
    offlineUpdate: false,
  },
  subscription: {
    fields: {},
    required: [],
    merge: 'server_authoritative',
    offlineCreate: false,
    offlineUpdate: false,
  },
};

// Only these entity types may be pushed from a desktop device.
export const SYNC_PUSH_ENTITIES = Object.keys(ENTITY_RULES);

export function validateEntityPayload(entityType, payload, { partial = false, operation = 'upsert' } = {}) {
  const rules = ENTITY_RULES[entityType];
  if (!rules) return { ok: false, error: `Unknown entity type: ${entityType}` };
  if (rules.merge === 'server_authoritative') {
    return { ok: false, error: `${entityType} is controlled by the online platform and cannot be changed offline.`, code: 'NOT_SYNCABLE' };
  }
  if (operation === 'delete') return { ok: true, value: {} };
  if (!payload || typeof payload !== 'object') return { ok: false, error: 'Payload must be an object.' };
  const value = {};
  for (const key of Object.keys(payload)) {
    if (!Object.prototype.hasOwnProperty.call(rules.fields, key)) {
      return { ok: false, error: `Field "${key}" is not allowed for ${entityType}.` };
    }
  }
  for (const [key, type] of Object.entries(rules.fields)) {
    if (payload[key] === undefined) continue;
    let v = payload[key];
    if (type === 'string') {
      if (typeof v !== 'string') return { ok: false, error: `${key} must be text.` };
      v = v.trim().slice(0, 2000);
    } else if (type === 'number') {
      v = Number(v);
      if (!Number.isFinite(v)) return { ok: false, error: `${key} must be a number.` };
      if (key === 'amount' && v < 0) return { ok: false, error: 'Amount cannot be negative.' };
    } else if (type === 'array') {
      if (!Array.isArray(v)) return { ok: false, error: `${key} must be a list.` };
      v = v.slice(0, 200).map((x) => String(x).slice(0, 160));
    }
    if (rules.enum && rules.enum[key] && !rules.enum[key].includes(v)) {
      return { ok: false, error: `Invalid value for ${key}.` };
    }
    value[key] = v;
  }
  if (!partial) {
    for (const key of rules.required) {
      const v = value[key];
      if (v === undefined || v === null || v === '' || (typeof v === 'number' && !Number.isFinite(v))) {
        return { ok: false, error: `${key} is required for ${entityType}.` };
      }
    }
  }
  return { ok: true, value };
}

export function diffFields(base, next) {
  const b = base && typeof base === 'object' ? base : {};
  const n = next && typeof next === 'object' ? next : {};
  const changed = [];
  for (const key of Object.keys(n)) {
    if (JSON.stringify(b[key]) !== JSON.stringify(n[key])) changed.push(key);
  }
  return changed;
}

// Conflict policy for incoming events. `base` is the record the client edited,
// `local` is the incoming client payload, `server` is the current server record.
// Returns { action: 'apply'|'merge'|'conflict'|'duplicate', payload?, fields? }.
export function decideConflict(entityType, { base, local, server }) {
  const rules = ENTITY_RULES[entityType];
  if (!rules) return { action: 'conflict', fields: [] };
  if (rules.merge === 'server_authoritative') return { action: 'conflict', fields: [] };
  const localChanged = diffFields(base, local);
  const serverChanged = diffFields(base, server);
  if (serverChanged.length === 0) return { action: 'apply', payload: local };
  const sameField = localChanged.filter((f) => serverChanged.includes(f));
  if (sameField.length === 0) {
    if (rules.merge === 'auto_disjoint') return { action: 'merge', payload: { ...server, ...pick(local, localChanged) }, fields: localChanged };
    return { action: 'conflict', fields: [], reason: 'stale_version' };
  }
  // Same field changed on both sides. Identical values are not a real conflict.
  const reallyConflicting = sameField.filter((f) => JSON.stringify(local[f]) !== JSON.stringify(server[f]));
  if (reallyConflicting.length === 0) {
    const merged = { ...server };
    for (const f of localChanged) {
      if (!(f in server) || JSON.stringify(base?.[f]) !== JSON.stringify(server[f]) || reallyConflicting.includes(f)) continue;
      merged[f] = local[f];
    }
    return { action: 'merge', payload: { ...server, ...pick(local, localChanged.filter((f) => !serverChanged.includes(f))) }, fields: localChanged.filter((f) => !serverChanged.includes(f)) };
  }
  return { action: 'conflict', fields: reallyConflicting };
}

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj && Object.prototype.hasOwnProperty.call(obj, k)) out[k] = obj[k];
  return out;
}

export function makeReceiptNo(deviceCode, seq) {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `PROV-${String(deviceCode || 'LOCAL').toUpperCase().slice(0, 8)}-${stamp}-${String(seq).padStart(4, '0')}`;
}
