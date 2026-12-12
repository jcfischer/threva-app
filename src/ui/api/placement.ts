import type { Result } from "./client";
import type { PlacementBudget, PlacementObservation, PlacementReason, PlacementSnapshot, PlacementTarget } from "./types";
import { type Fields, arrayOf, checkedResult, hasFields, id, object, oneOf, optional, rangerKey, time } from "./validation";

const LIMIT = 128;
const reasons = { excluded: true, manual: true, stale: true, busy: true, unavailable: true, policy: true, expired: true, capacity: true } satisfies Record<PlacementReason, true>;

const sample = {
  alias: optional(value => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9 _-]{0,47}$/.test(value)),
  ageMs: optional(time),
  validUntil: optional(time),
};

function target(value: unknown): boolean {
  if (!object(value) || (value.ageMs === undefined) !== (value.validUntil === undefined)) return false;
  if (value.decision === "selected") return hasFields(value, { ...sample, decision: () => true } satisfies Fields<Extract<PlacementTarget, { decision: "selected" }>>);
  return value.decision === "refused" && hasFields(value, {
    ...sample, decision: () => true, reason: oneOf(reasons),
  } satisfies Fields<Extract<PlacementTarget, { decision: "refused" }>>);
}

function budget(value: unknown): boolean {
  if (!object(value)) return false;
  const common = { freshness: () => true, ageMs: time, validUntil: time, resetsAt: (n: unknown) => time(n) && n <= 8.64e15 };
  if (value.freshness === "expired") return hasFields(value, common satisfies Fields<Extract<PlacementBudget, { freshness: "expired" }>>);
  return value.freshness === "fresh" && hasFields(value, {
    ...common,
    spentUsd: n => typeof n === "number" && Number.isFinite(n) && n >= 0,
    limitUsd: n => typeof n === "number" && Number.isFinite(n) && n > 0,
  } satisfies Fields<Extract<PlacementBudget, { freshness: "fresh" }>>);
}

const observationFields = {
  requestId: id, runId: optional(id), sessionId: optional(id), attentionKey: optional(rangerKey),
  mode: oneOf({ default: true, named: true, auto: true } satisfies Record<PlacementObservation["mode"], true>),
  state: oneOf({
    assigned: true, refused: true, disconnected: true, "awaiting-verification": true,
    failed: true, cancelled: true, verified: true, unknown: true,
  } satisfies Record<PlacementObservation["state"], true>),
  receipt: oneOf({ unknown: true, validated: true, invalid: true } satisfies Record<PlacementObservation["receipt"], true>),
  targets: value => Array.isArray(value) && value.length > 0 && value.length <= LIMIT && arrayOf(target)(value),
  adopted: optional(value => value === true),
  verified: optional(value => value === true),
  slot: optional(oneOf({ held: true, released: true } satisfies Record<NonNullable<PlacementObservation["slot"]>, true>)),
  cleanup: optional(oneOf({ pending: true, confirmed: true, failed: true } satisfies Record<NonNullable<PlacementObservation["cleanup"]>, true>)),
  budget: optional(budget),
} satisfies Fields<PlacementObservation>;

function coherent(row: PlacementObservation, at: number): boolean {
  const { targets, budget, state, receipt, runId, sessionId } = row;
  if (targets.some(t => t.ageMs !== undefined && (t.ageMs > at || t.validUntil === undefined || t.validUntil <= at))) return false;
  if (budget && (budget.ageMs > at || budget.validUntil <= at - budget.ageMs || budget.validUntil > budget.resetsAt ||
    (budget.freshness === "fresh" && budget.validUntil <= at))) return false;
  if (row.mode !== "auto" && targets.length !== 1) return false;
  const count = targets.filter(t => t.decision === "selected").length;
  if (runId ? !sessionId || count !== 1 : sessionId || count || state !== "refused" || row.attentionKey || row.slot || row.cleanup) return false;
  if (state === "verified") return !!row.verified && !!row.adopted && receipt === "validated";
  if (row.verified || (row.adopted && state !== "awaiting-verification")) return false;
  if (state === "awaiting-verification" || state === "failed") return receipt === "validated";
  return state === "cancelled" || receipt === "unknown" || (state === "unknown" && receipt === "invalid");
}

const fields = {
  version: value => value === 1,
  observedAt: time,
  coverage: oneOf({ ready: true, unavailable: true } satisfies Record<PlacementSnapshot["coverage"], true>),
  observations: value => Array.isArray(value) && value.length <= LIMIT && arrayOf(item => object(item) && hasFields(item, observationFields))(value),
} satisfies Fields<PlacementSnapshot>;

function snapshot(value: unknown): value is PlacementSnapshot {
  if (!object(value) || !hasFields(value, fields)) return false;
  const rows = value.observations as PlacementObservation[];
  if (value.coverage === "unavailable") return rows.length === 0;
  for (const field of ["requestId", "runId", "sessionId", "attentionKey"] as const) {
    const ids = rows.map(row => row[field]).filter(Boolean);
    if (new Set(ids).size !== ids.length) return false;
  }
  return rows.every(row => coherent(row, value.observedAt as number));
}

export function placementResult(reply: unknown, signal?: AbortSignal): Result<PlacementSnapshot> {
  return checkedResult(reply, snapshot, signal);
}
