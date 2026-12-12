import { type Fields, type Validator, arrayOf, checkedResult, hasFields, id, object, oneOf, optional, rangerKey, time } from "./validation";
import type { Result } from "./client";
import type { LiveWorkCriterion, LiveWorkRun, LiveWorkSnapshot, LiveWorkSource, LiveWorkSourceReading } from "./types";

const VERSION: LiveWorkSnapshot["version"] = 1;
const MAX_ITEMS = 2_048;

const SOURCES = { codex: true, claude: true, soma: true, ranger: true, cortex: true } satisfies Record<LiveWorkSource, true>;
const COVERAGE = { ready: true, unavailable: true } satisfies Record<LiveWorkSourceReading["state"], true>;
const CRITERION_STATES = { pending: true, passed: true, failed: true, deferred: true, dropped: true } satisfies Record<LiveWorkCriterion["state"], true>;
const OUTCOMES = { succeeded: true, failed: true, cancelled: true } satisfies Record<Extract<LiveWorkRun, { state: "completed" }>["outcome"], true>;
const WAIT_TARGETS = { principal: true, other: true } satisfies Record<Extract<LiveWorkRun, { state: "waiting" }>["waitingOn"], true>;

const text = (value: unknown): value is string => typeof value === "string" && value.length <= 512 && value.trim().length > 0 && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value);
const basename = (value: unknown): boolean => text(value) && value !== "." && value !== ".." && !/[\\/]/.test(value);
export const sessionTarget = (value: unknown): boolean =>
  typeof value === "string" && /^\/mc\/\?desk=conversation&conversation=[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
export const evidenceTarget = (value: unknown): boolean =>
  sessionTarget(value) || (typeof value === "string" && value.length <= 2_048 && /^https:\/\/github\.com\/[\w-]+\/(?!\.{1,2}\/)[\w.-]+\/(?:pull|issues)\/[1-9]\d*$/.test(value));

const sourceFields = {
  source: oneOf(SOURCES),
  state: oneOf(COVERAGE),
} satisfies Fields<LiveWorkSourceReading>;

const evidenceFields = {
  summary: text,
  href: optional(evidenceTarget),
} satisfies Fields<NonNullable<LiveWorkCriterion["evidence"]>>;

const criterionFields = {
  id,
  label: text,
  state: oneOf(CRITERION_STATES),
  evidence: optional(value => object(value) && hasFields(value, evidenceFields)),
} satisfies Fields<LiveWorkCriterion>;

const criterion = (value: unknown): boolean =>
  object(value) && hasFields(value, criterionFields) && (value.state !== "passed" || value.evidence !== undefined);

type RunState = LiveWorkRun["state"];
type CommonRun = Pick<LiveWorkRun, keyof LiveWorkRun>;

const runFields = {
  id,
  source: oneOf(SOURCES),
  state: () => true,
  sessionId: id,
  parentRunId: optional(id),
  projectId: optional(id),
  project: optional(text),
  worker: optional(text),
  title: optional(text),
  phase: optional(text),
  activity: optional(text),
  startedAt: optional(time),
  lastEvidenceAt: optional(time),
  criteria: optional(arrayOf(criterion)),
  toolLabels: optional(arrayOf(text)),
  fileBasenames: optional(arrayOf(basename)),
  branch: optional(value => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/.test(value)),
  pullRequest: optional(value => time(value) && value > 0),
  milestones: optional(arrayOf(text)),
  openSession: optional(sessionTarget),
} satisfies Fields<CommonRun>;

const stateFields = {
  working: { lastEvidenceAt: time, interacting: optional(value => typeof value === "boolean") },
  waiting: { waitingOn: oneOf(WAIT_TARGETS), attentionKey: optional(text) },
  dormant: {},
  completed: { endedAt: time, outcome: oneOf(OUTCOMES) },
} satisfies {
  [S in RunState]: Fields<Omit<Extract<LiveWorkRun, { state: S }>, keyof CommonRun>>;
} & { working: { lastEvidenceAt: Validator } };

function run(value: unknown): boolean {
  if (!object(value) || typeof value.state !== "string" || !Object.hasOwn(stateFields, value.state)) return false;
  return hasFields(value, { ...runFields, ...stateFields[value.state as RunState] });
}

const snapshotFields = {
  version: value => value === VERSION,
  observedAt: time,
  sources: arrayOf(value => object(value) && hasFields(value, sourceFields)),
  runs: arrayOf(run),
  spotlightRunId: value => value === null || id(value),
} satisfies Fields<LiveWorkSnapshot>;

function validParents(runs: ReadonlyMap<string, LiveWorkRun>): boolean {
  const checked = new Set<string>();
  for (const id of runs.keys()) {
    const path = new Set<string>();
    let current: string | undefined = id;
    while (current !== undefined && !checked.has(current)) {
      const run = runs.get(current);
      if (!run || path.has(current)) return false;
      path.add(current);
      current = run.parentRunId;
    }
    for (const id of path) checked.add(id);
  }
  return true;
}

function withinItemLimit(value: Record<string, unknown>): boolean {
  const { sources, runs } = value;
  if (!Array.isArray(sources) || !Array.isArray(runs) || sources.length !== Object.keys(SOURCES).length) return false;
  let remaining = MAX_ITEMS - sources.length - runs.length;
  if (remaining < 0) return false;
  for (const run of runs as unknown[]) {
    if (!object(run)) return false;
    for (const items of [run.criteria, run.toolLabels, run.fileBasenames, run.milestones]) {
      if (Array.isArray(items)) remaining -= items.length;
    }
    if (remaining < 0) return false;
  }
  return true;
}

function snapshot(value: unknown): value is LiveWorkSnapshot {
  return object(value) && withinItemLimit(value) && hasFields(value, snapshotFields);
}

function consistentTimes(run: LiveWorkRun, observedAt: number): boolean {
  const { startedAt, lastEvidenceAt } = run;
  const latest = run.state === "completed" ? run.endedAt : observedAt;
  if (latest > observedAt || (startedAt !== undefined && startedAt > latest)) return false;
  return lastEvidenceAt === undefined || (lastEvidenceAt <= latest && (startedAt === undefined || startedAt <= lastEvidenceAt));
}

function validAttentionKey(run: LiveWorkRun): boolean {
  if (run.state !== "waiting" || run.attentionKey === undefined) return true;
  const key = run.attentionKey;
  if (key.length > 256 || /\s/.test(key)) return false;
  if (/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(key)) return true;
  if (run.source !== "ranger" || run.waitingOn !== "principal") return false;
  return rangerKey(key);
}

function validSnapshot(value: LiveWorkSnapshot): boolean {
  const coverage = new Map(value.sources.map(source => [source.source, source.state]));
  if (coverage.size !== Object.keys(SOURCES).length || coverage.size !== value.sources.length) return false;
  const runs = new Map(value.runs.map(run => [run.id, run]));
  if (runs.size !== value.runs.length || !validParents(runs)) return false;
  if (value.spotlightRunId !== null && runs.get(value.spotlightRunId)?.state !== "working") return false;
  return value.runs.every(run => {
    if (!consistentTimes(run, value.observedAt) || !validAttentionKey(run)) return false;
    if ((run.state === "working" || run.state === "waiting") && coverage.get(run.source) !== "ready") return false;
    return run.criteria === undefined || new Set(run.criteria.map(criterion => criterion.id)).size === run.criteria.length;
  });
}

export function liveWorkResult(reply: unknown, signal?: AbortSignal): Result<LiveWorkSnapshot> {
  return checkedResult(reply, (value): value is LiveWorkSnapshot => snapshot(value) && validSnapshot(value), signal);
}
