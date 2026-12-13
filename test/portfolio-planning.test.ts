import { test, expect } from "bun:test";
import { planningClient, type PlanningView } from "@desk/planning";
import { newRequestId } from "@desk/request-id";
import { savedTargets } from "../src/ui/portfolio/planning";
import { weeklyDraft } from "../src/ui/portfolio/plan-editor";

const version = "e".repeat(64);
const base: PlanningView = { version, approved: null, actuals: null, comparison: null, scenario: null,
  approvals: [], balance: null, handoff: null, enforcement: false };
const draft = { ...weeklyDraft("P1"), currency: "CHF" };
const periodId = draft.periods[0].id;
const used = { humanMinutes: null, agentMinutes: null, costMinor: null, attentionMinutes: null, outcomes: null };
const preview: PlanningView = {
  ...base, scenario: draft, comparison: {
    periods: [{ periodId, active: true, reviewDue: false, protectedTime: false, totals: used }],
    rows: [{ projectId: "P1", periodId, used, driftAlert: null, driftBps: null, actualBps: null, targetBps: 10000,
      pressures: { humanMinutes: "unknown", agentMinutes: "unknown", costMinor: "unknown", attentionMinutes: "unknown" } }],
  },
};

test("plan client keeps scenarios same-origin and refuses altered, incomplete or active-policy responses", async () => {
  const id = newRequestId();
  const input = { expectedVersion: version, action: { kind: "compare" as const, plan: draft } };
  const client = (data: unknown) => planningClient(async (path, init) => {
    expect(path).toBe("/api/desk/portfolio/plan");
    expect(init).toMatchObject({ method: "POST", cache: "no-store", mode: "same-origin", redirect: "error" });
    expect(new Headers(init?.headers).get("X-Request-Id")).toBe(id);
    expect(JSON.parse(init?.body as string)).toEqual(input);
    return Response.json(data);
  });
  expect((await client(preview).submit(input, id)).ok).toBeTrue();
  for (const bad of [
    { ...preview, enforcement: true }, { ...preview, comparison: null },
    { ...preview, scenario: { ...draft, currency: "EUR" } },
    { ...preview, comparison: { ...preview.comparison, rows: [] } },
    { ...preview, receipt: { requestId: id, at: 123, replayed: false } },
  ]) expect((await client(bad).submit(input, id)).ok).toBeFalse();
});

test("approved periods cannot parent themselves on read", async () => {
  const approved = { ...draft, periods: [{ ...draft.periods[0], parent: periodId }] };
  const result = await planningClient(async () => Response.json({ ...base, approved, actuals: preview.comparison })).read();
  expect(result.ok).toBeFalse();
});

test("an approval needs a saved plan and a fresh receipt must match the submitted allocation", async () => {
  const id = newRequestId();
  const submit = (approved: PlanningView["approved"], replayed: boolean) => planningClient(async () => Response.json({
    ...base, approved, actuals: approved ? preview.comparison : null,
    approvals: [{ requestId: id, at: 10, kind: "approve", subject: draft.policyId }],
    receipt: { requestId: id, at: 10, replayed },
  })).submit({ expectedVersion: version, approved: true, action: { kind: "approve", plan: draft } }, id);
  const changed = structuredClone(draft);
  changed.periods[0].allocations[0].measure = "agentMinutes";
  expect((await submit(null, false)).ok).toBeFalse();
  expect((await submit(null, true)).ok).toBeFalse();
  expect((await submit(changed, false)).ok).toBeFalse();
  expect((await submit(changed, true)).ok).toBeTrue();
});

test("Ranger preview must identify its approved measure", async () => {
  const limit = { soft: 15, hard: 30, used: null };
  const read = (measure?: string) => planningClient(async () => Response.json({
    ...base, approved: draft, actuals: preview.comparison,
    handoff: { version: 1, observedAt: 1, expiresAt: 2, currency: draft.currency,
      entries: [{ startAt: 1, endAt: 2, priority: true, approvalId: version, workIds: [version], preview: {
        version: 1, policyId: draft.policyId, periodId, projectId: "P1", measure,
        targetBps: 10000, actualBps: null, protectedTime: false,
        budgets: { humanMinutes: limit, agentMinutes: limit, costMinor: limit, attentionMinutes: limit },
      } }] },
  })).read();
  expect((await read("humanMinutes")).ok).toBeTrue();
  expect((await read("agentMinutes")).ok).toBeFalse();
  expect((await read("unrecognized")).ok).toBeFalse();
  expect((await read()).ok).toBeFalse();
});

test("plan approval and reading receipts must match the submitted subject and UUID", async () => {
  const id = newRequestId();
  const inputs = [{ kind: "approve" as const, plan: draft }, { kind: "observe" as const, observation: {
    id: "reading", workId: version, currency: "CHF", attentionMinutes: 5, at: 1,
  } }];
  for (const action of inputs) {
    const submit = (subject: string, requestId = id) => planningClient(async () => Response.json({
      ...base, approved: draft, actuals: preview.comparison, approvals: [{ requestId: id, at: 10, kind: action.kind, subject }],
      receipt: { requestId, at: 10, replayed: false },
    })).submit({ expectedVersion: version, approved: true, action }, id);
    const subject = action.kind === "approve" ? draft.policyId : action.observation.id;
    expect((await submit(subject)).ok).toBeTrue();
    expect((await submit("other")).ok).toBeFalse();
    expect((await submit(subject, newRequestId())).ok).toBeFalse();
  }
});

test("saved targets match the same period, project, measure and applicable currency", () => {
  const period = draft.periods[0];
  const time = period.allocations[0];
  const cost = { ...time, projectId: "P2", measure: "costMinor" as const, targetBps: 3000 };
  const second = { ...period, id: "next", allocations: [{ ...time, targetBps: 1000 }] };
  const find = savedTargets({ ...draft, periods: [second, { ...period, allocations: [cost, time] }] }, "CHF");
  expect(find(period, time)).toBe(10000);
  expect(find(second, time)).toBe(1000);
  expect(find(period, cost)).toBe(3000);
  expect(find(period, { ...time, measure: "costMinor" })).toBeUndefined();
  expect(find(period, { ...time, projectId: "P3" })).toBeUndefined();
  expect(find({ ...period, endAt: period.endAt + 1 }, time)).toBeUndefined();
  expect(find({ ...period, id: "other" }, time)).toBeUndefined();
  const changed = savedTargets({ ...draft, periods: [{ ...period, allocations: [time, cost] }] }, "EUR");
  expect(changed(period, cost)).toBeUndefined();
  expect(changed(period, time)).toBe(10000);
});
