import type { DeskApiRouteTypes, PlanActual, PlanAllocation, PlanExport, PlanHandoff, PlanPeriod, PortfolioPlan } from "@the-metafactory/cortex/desk-api";
import type { Fetch, Result } from "./client";
import type { RequestId } from "./request-id";
import { arrayOf, object, oneOf, optional, time, type Validator } from "./validation";
import { shape, text } from "./wall-strategy";

const path = "/api/desk/portfolio/plan";
type Route = DeskApiRouteTypes[`POST ${typeof path}`];
export type PlanningView = Route["response"];
type Request = Route["request"];
type Assessment = NonNullable<PlanningView["actuals"]>;

const nullable = (validate: Validator) => (v: unknown) => v === null || validate(v);
const bool = (v: unknown) => typeof v === "boolean";
const key = (v: unknown) => text(v) && /^[A-Za-z0-9_.-]{1,128}$/.test(v);
const currency = (v: unknown) => text(v) && /^[A-Z]{3}$/.test(v);
const digest = (v: unknown) => text(v) && /^[a-f0-9]{64}$/.test(v);
const one = (v: unknown) => v === 1;
const basis = (v: unknown) => time(v) && v <= 10000;
const instant = (v: unknown) => time(v) && v <= 4_503_599_627_370_495;
const range = { startAt: instant, endAt: instant };
const limits = { soft: time, hard: time };
const dimensions = (check: Validator) => ({ humanMinutes: check, agentMinutes: check, costMinor: check, attentionMinutes: check });
const usage = shape({ ...dimensions(nullable(time)), outcomes: nullable(time) });
const measure = oneOf({ humanMinutes: true, agentMinutes: true, costMinor: true, attentionMinutes: true, outcomes: true });
const allocation = shape<PlanAllocation>({
  projectId: key, areaId: nullable(text), targetBps: basis, driftBps: basis,
  measure,
  limits: shape(dimensions(shape(limits))),
});
const period = shape<PlanPeriod>({
  ...range, reviewAt: instant, id: key, parent: nullable(key),
  horizon: oneOf({ mission: true, annual: true, quarterly: true, weekly: true, daily: true, live: true }),
  protected: arrayOf(shape(range)), allocations: arrayOf(allocation),
});
const plan = shape<PortfolioPlan>({ version: one, policyId: key, currency, periods: arrayOf(period) });
const actual = shape<PlanActual>({
  periodId: key, projectId: key, targetBps: basis, actualBps: nullable(basis), driftBps: nullable(Number.isSafeInteger),
  driftAlert: nullable(bool), used: usage, pressures: shape(dimensions(oneOf({ unknown: true, within: true, soft: true, hard: true }))),
});
const assessment = shape<Assessment>({
  rows: arrayOf(actual), periods: arrayOf(shape({ periodId: key, active: bool, reviewDue: bool, protectedTime: bool, totals: usage })),
});
const preview = shape<PlanHandoff>({
  version: one, policyId: key, periodId: key, projectId: key, protectedTime: bool, measure, targetBps: basis, actualBps: nullable(basis),
  budgets: shape(dimensions(shape({ ...limits, used: nullable(time) }))),
});
const handoff = shape<PlanExport>({
  version: one, observedAt: instant, expiresAt: instant, currency,
  entries: arrayOf(shape({ ...range, priority: bool, workIds: arrayOf(digest), preview, approvalId: text })),
});
const view = shape<PlanningView>({
  version: digest, approved: nullable(plan), scenario: nullable(plan), actuals: nullable(assessment), comparison: nullable(assessment),
  balance: nullable(arrayOf(shape({ areaId: text, areaTitle: text, targetShare: Number.isFinite, actualShare: Number.isFinite, completions: time }))),
  approvals: arrayOf(shape({ kind: oneOf({ observe: true, approve: true }), at: instant, subject: key, requestId: text })),
  receipt: optional(shape({ requestId: text, at: instant, replayed: bool })), handoff: nullable(handoff), enforcement: v => v === false,
});

function canonical(input: PortfolioPlan) {
  return JSON.stringify(input, (_, value: unknown): unknown => object(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value);
}

function complete(input: PortfolioPlan | null, facts: Assessment | null) {
  if (!input || !facts) return input === null && facts === null;
  const periods = new Map(input.periods.map(item => [item.id, item]));
  if (!periods.size || periods.size > 64 || periods.size !== input.periods.length || facts.periods.length !== periods.size) return false;
  const rows = new Map(facts.rows.map(row => [JSON.stringify([row.periodId, row.projectId]), row.targetBps]));
  let count = 0;
  for (const item of input.periods) {
    if (!item.allocations.length || item.allocations.length > 64 || !facts.periods.some(row => row.periodId === item.id)) return false;
    const seen = new Set([item.id]);
    let parent = item.parent;
    while (parent !== null) {
      const ancestor = periods.get(parent);
      if (!ancestor || seen.has(parent)) return false;
      seen.add(parent);
      parent = ancestor.parent;
    }
    for (const allocation of item.allocations) {
      const id = JSON.stringify([item.id, allocation.projectId]);
      if (rows.get(id) !== allocation.targetBps) return false;
      rows.delete(id);
      count++;
    }
  }
  return !rows.size && count === facts.rows.length;
}

function consistent(value: PlanningView, write?: { input: Request; id: RequestId }) {
  if (!complete(value.approved, value.actuals) || !complete(value.scenario, value.comparison) || (value.handoff && !value.approved)) return false;
  if (value.handoff && value.approved) {
    const { observedAt, expiresAt } = value.handoff;
    if (value.handoff.currency !== value.approved.currency || expiresAt <= observedAt || expiresAt - observedAt > 60000) return false;
    const periods = new Map(value.approved.periods.map(period => [period.id, period]));
    for (const { preview, startAt, endAt } of value.handoff.entries) {
      if (startAt !== observedAt || endAt !== expiresAt) return false;
      const allocation = periods.get(preview.periodId)?.allocations.find(row => row.projectId === preview.projectId);
      if (!allocation || value.approved.policyId !== preview.policyId ||
          allocation.measure !== preview.measure || allocation.targetBps !== preview.targetBps) return false;
    }
  }
  if (!write) return !value.receipt && !value.scenario;
  const { input, id } = write;
  if (input.action.kind === "compare") return !value.receipt && value.version === input.expectedVersion &&
    value.scenario !== null && canonical(value.scenario) === canonical(input.action.plan);
  if (input.action.kind === "approve" && (!value.approved ||
      (!value.receipt?.replayed && canonical(value.approved) !== canonical(input.action.plan)))) return false;
  const subject = input.action.kind === "observe" ? input.action.observation.id : input.action.plan.policyId;
  return !value.scenario && value.receipt?.requestId === id && value.approvals.some(row =>
    row.requestId === id && row.kind === input.action.kind && row.subject === subject && row.at === value.receipt?.at);
}

export function planningClient(send: Fetch) {
  async function load(write?: { input: Request; id: RequestId }): Promise<Result<PlanningView>> {
    try {
      const result = await send(path, {
        cache: "no-store", mode: "same-origin", redirect: "error",
        ...(write ? { method: "POST", headers: { "content-type": "application/json", "X-Request-Id": write.id },
          body: JSON.stringify(write.input) } : { method: "GET" }),
      });
      if (!result.ok) return { ok: false, status: result.status, message: null };
      const data: unknown = await result.json();
      if (view(data) && consistent(data, write)) return { ok: true, data };
    } catch (error) {
      if (!(error instanceof Error)) throw error;
    }
    return { ok: false, status: 0, message: null };
  }
  return { read: () => load(), submit: (input: Request, id: RequestId) => load({ input, id }) };
}
