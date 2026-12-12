import type { WallSelection, WallStrategy } from "@the-metafactory/cortex/desk-api";
import { type Fields, type Validator, arrayOf, hasFields, id, object, oneOf, optional, rangerKey, time } from "./validation";

export const shape = <T>(fields: Fields<T>) => (value: unknown): value is T =>
  object(value) && hasFields(value, fields);
export const text = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "" && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value);
export const date = (value: unknown): boolean =>
  text(value) && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().startsWith(value);
const instant = (value: unknown): boolean => text(value) && date(value.slice(0, 10)) &&
  /T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?Z$/.test(value) && Number.isFinite(Date.parse(value));
const bool = (value: unknown) => typeof value === "boolean";
const positiveOrZero = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0;
const yes = (value: unknown) => value === true;

const selection = {
  view: oneOf({ portfolio: true, current: true, exceptions: true }),
  horizon: oneOf({ now: true, today: true, "this-week": true, "next-30-days": true }),
  comparison: oneOf({ baseline: true, "previous-week": true, "previous-month": true }),
  severity: oneOf({ critical: true, warning: true, attention: true, informational: true }),
} satisfies Fields<WallSelection>;

export function wallQuery(input: WallSelection): string | null {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) {
    if (typeof value !== "string" || !Object.hasOwn(selection, key) || !selection[key as keyof WallSelection](value)) return null;
    query.set(key, value);
  }
  return query.size ? "?" + query.toString() : "";
}

const warning = { "at-risk": true, "off-track": true } as const;
const sample = { at: instant, value: Number.isFinite, unit: text };
const metric = { id, goal: id, direction: oneOf({ higher: true, lower: true }), source: id, available: optional(bool) };
const fresh = {
  ...metric, ...sample, state: oneOf({ fresh: true }), ruleId: optional(id),
  signal: optional(oneOf(warning)), discrepancy: optional(bool),
};
const measurement: Validator = value => {
  if (!object(value)) return false;
  if ("masked" in value) return hasFields(value, { id, goal: id, masked: yes });
  if (value.state === "never-measured") return hasFields(value, { ...metric, state: oneOf({ "never-measured": true }) });
  if (value.state !== "fresh") return hasFields(value, {
    ...metric, state: oneOf({ stale: true, unavailable: true }), last: shape(sample),
  });
  if (value.trend === "insufficient-history") return hasFields(value, { ...fresh, trend: oneOf({ "insufficient-history": true }) });
  return hasFields(value, {
    ...fresh, trend: oneOf({ improving: true, stable: true, worsening: true }), delta: Number.isFinite,
    baseline: shape({ ...sample, period: selection.comparison }),
  });
};

const common = {
  id, title: text, assessedAt: optional(instant), assessment: oneOf({ ...warning, "on-track": true, unknown: true }),
  overdue: bool, cadence: oneOf({ weekly: true, monthly: true, quarterly: true }),
  lastReview: optional(instant), nextReview: optional(date),
};
const lifecycle = { draft: true, active: true, paused: true } as const;
const project = shape({
  ...common, source: oneOf({ threva: true }), kind: oneOf({ project: true }),
  lifecycle: oneOf({ ...lifecycle, completed: true, archived: true }),
});
const objective = shape({
  ...common, source: oneOf({ soma: true }), kind: oneOf({ mission: true, goal: true }),
  lifecycle: oneOf({ ...lifecycle, unknown: true, achieved: true, dropped: true }),
});
const work = { id, kind: oneOf({ task: true, meeting: true, run: true }) };
const attentionKey = (value: unknown) => text(value) &&
  (value.startsWith("ranger:") ? rangerKey(value) : /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/.test(value));
const source = oneOf({ ready: true, unavailable: true });
export const isStrategy = shape<WallStrategy>({
  ...selection, severity: optional(selection.severity), timeZone: text,
  coverage: shape({ missions: source, goals: source, projects: source,
    measurements: oneOf({ ready: true, unavailable: true, partial: true }) }),
  records: arrayOf(row => project(row) || objective(row)),
  links: arrayOf(shape({ from: id, to: id, primary: bool, weight: optional(positiveOrZero),
    origin: oneOf({ confirmed: true, native: true }) })),
  measurements: arrayOf(measurement),
  rules: arrayOf(shape({ id, measurement: id, approved: yes, condition: text, signal: oneOf(warning),
    threshold: Number.isFinite, unit: text, tolerance: positiveOrZero, graceHours: time })),
  work: arrayOf(shape({ ...work, title: text, projects: arrayOf(id), start: optional(instant), end: optional(instant),
    due: optional(instant), active: optional(bool), blocked: optional(bool), neglected: optional(bool), attentionKey: optional(attentionKey) })),
  needsYou: arrayOf(shape({ ...work, title: text, attentionKey })),
  exceptions: arrayOf(shape({
    severity: selection.severity, reason: oneOf({
      ...warning, "missed-deadline": true, blocked: true, "overdue-review": true, "worsening-trend": true,
      neglected: true, stale: true, unavailable: true, "never-measured": true,
      "assessment-disagreement": true, "unlinked-project": true,
    }), record: optional(id), measurement: optional(id), ruleId: optional(id), work: optional(shape(work)),
    source: optional(oneOf({ missions: true, goals: true, projects: true, measurements: true })),
  })),
  totals: shape({ mission: time, goal: time, project: time, work: time }),
  rollups: arrayOf(shape({ id, goals: time, projects: time, work: time,
    weightedLinks: optional(time), directWeight: optional(value => value === null || positiveOrZero(value)) })),
});

export const unique = (keys: string[]) => new Set(keys).size === keys.length;
const workKey = (row: { id: string; kind: string }) => row.kind + "/" + row.id;

function validReading(row: WallStrategy["measurements"][number], rules: Map<string, WallStrategy["rules"][number]>, period: string) {
  if ("masked" in row || row.state !== "fresh") return true;
  if (row.available === false) return false;
  if (row.trend !== "insufficient-history" && (row.baseline.unit !== row.unit || row.baseline.period !== period ||
    Date.parse(row.baseline.at) >= Date.parse(row.at))) return false;
  if (!row.ruleId) return row.signal === undefined && row.discrepancy === undefined;
  const rule = rules.get(row.ruleId);
  return rule?.measurement === row.id && rule.signal === row.signal && rule.unit === row.unit;
}

function validCounts(s: WallStrategy, records: Map<string, WallStrategy["records"][number]["kind"]>) {
  const { mission, goal, project, work } = s.totals;
  if (mission + goal + project !== records.size || work !== s.work.length ||
    mission !== s.records.filter(r => r.kind === "mission").length ||
    goal !== s.records.filter(r => r.kind === "goal").length) return false;
  const children = Map.groupBy(s.links, link => link.to);
  return s.rollups.every(row => {
    if (!records.has(row.id) || row.work > work) return false;
    const direct = children.get(row.id) ?? [];
    const goals = direct.filter(edge => records.get(edge.from) === "goal");
    const projects = new Set(direct.filter(edge => records.get(edge.from) === "project").map(edge => edge.from));
    for (const child of goals) {
      for (const edge of children.get(child.from) ?? []) projects.add(edge.from);
    }
    return row.goals === goals.length && row.projects === projects.size;
  });
}

function matchesSelection(s: WallStrategy, query: WallSelection) {
  if (s.view !== (query.view ?? "portfolio") || s.comparison !== (query.comparison ?? "baseline") ||
    s.horizon !== (query.horizon ?? "today") || s.severity !== query.severity) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: s.timeZone });
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
  return true;
}

function indexStrategy(s: WallStrategy) {
  const records = new Map(s.records.map(r => [r.id, r.kind]));
  const metrics = new Map(s.measurements.map(r => [r.id, r]));
  const rules = new Map(s.rules.map(r => [r.id, r]));
  const jobs = new Map(s.work.map(r => [workKey(r), r]));
  return { records, metrics, rules, jobs };
}

type StrategyIndex = ReturnType<typeof indexStrategy>;

function uniqueReferences(s: WallStrategy, { records, metrics, rules, jobs }: StrategyIndex) {
  if (records.size !== s.records.length || metrics.size !== s.measurements.length || rules.size !== s.rules.length ||
    jobs.size !== s.work.length || !unique(s.needsYou.map(r => r.attentionKey)) ||
    !unique(s.needsYou.map(workKey)) || !unique(s.links.map(r => r.from + "/" + r.to)) ||
    !unique(s.links.filter(r => r.primary).map(r => r.from + "/" + String(records.get(r.to)))) ||
    !unique(s.rollups.map(r => r.id)) || records.size !== s.rollups.length) return false;
  return true;
}

function validAudience(s: WallStrategy, personal: boolean) {
  if (!personal && (s.work.length || s.needsYou.length || s.links.some(r => r.weight !== undefined) ||
    s.records.some(r => r.assessment !== "unknown" || !!r.assessedAt || !!r.lastReview || !!r.nextReview || r.overdue) ||
    s.rollups.some(r => r.weightedLinks !== undefined || r.directWeight !== undefined))) return false;
  return true;
}

function validLinks(s: WallStrategy, { records }: StrategyIndex) {
  for (const { from, to, origin } of s.links) {
    const child = records.get(from);
    const parent = records.get(to);
    if (child === "goal" && parent === "mission" && origin === "native") continue;
    if (child !== "project" || origin !== "confirmed" || (parent !== "goal" && parent !== "mission")) return false;
  }
  return true;
}

function validMeasurements(s: WallStrategy, { records, metrics, rules }: StrategyIndex, personal: boolean) {
  for (const row of s.measurements) {
    if (records.get(row.goal) !== "goal" || personal === ("masked" in row) || !validReading(row, rules, s.comparison)) return false;
  }
  for (const rule of s.rules) {
    const metric = metrics.get(rule.measurement);
    if (!metric || !("ruleId" in metric) || metric.ruleId !== rule.id) return false;
  }
  return true;
}

function validWork(s: WallStrategy, { records, jobs }: StrategyIndex) {
  for (const row of s.work) {
    if (!unique(row.projects) || row.projects.some(p => records.get(p) !== "project") ||
      (row.end && (!row.start || Date.parse(row.end) <= Date.parse(row.start)))) return false;
  }
  for (const row of s.needsYou) {
    const job = jobs.get(workKey(row));
    if (job && job.attentionKey !== row.attentionKey) return false;
  }
  return true;
}

function validExceptions(s: WallStrategy, { records, metrics, rules, jobs }: StrategyIndex, personal: boolean) {
  for (const row of s.exceptions) {
    if (row.source && (row.reason !== "unavailable" || s.coverage[row.source] !== "unavailable")) return false;
    if (row.reason === "unlinked-project" && (!row.record || records.get(row.record) !== "project")) return false;
    if (!personal && (row.measurement || row.ruleId || (row.record && row.reason !== "unlinked-project"))) return false;
    if ((s.severity && row.severity !== s.severity) || [row.source, row.record, row.work].filter(Boolean).length !== 1 ||
      (row.record && !records.has(row.record)) || (row.work && !jobs.has(workKey(row.work))) ||
      (row.measurement && (!row.record || metrics.get(row.measurement)?.goal !== row.record)) ||
      (row.ruleId && (!row.measurement || rules.get(row.ruleId)?.measurement !== row.measurement))) return false;
  }
  return true;
}

export function validStrategy(s: WallStrategy, personal: boolean, query: WallSelection): boolean {
  if (!matchesSelection(s, query) || !validAudience(s, personal)) return false;
  const index = indexStrategy(s);
  return uniqueReferences(s, index) && validLinks(s, index) && validMeasurements(s, index, personal) &&
    validWork(s, index) && validExceptions(s, index, personal) && validCounts(s, index.records);
}
