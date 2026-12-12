import { discoveryFields, discoveryPath, discoveryResult, type DiscoveryAction } from "./discovery";
import type { DeskApiRouteTypes } from "@the-metafactory/cortex/desk-api";
import type { Fetch, Result } from "./client";
import type { RequestId } from "./request-id";
import { arrayOf, id, object, time, oneOf, optional } from "./validation";

import { shape, date, text } from "./wall-strategy";

const path = "/api/desk/wall/v1/catalog";
export type Catalog = DeskApiRouteTypes[`GET ${typeof path}`]["response"];
type Edit = DeskApiRouteTypes[`POST ${typeof path}`]["request"];
export type Change = Edit["change"];
export type Observation = Catalog["history"][number]["input"];
export type Entry = Catalog["records"][number];
export type ReviewSchedule = NonNullable<Catalog["reviewSchedules"]>[number];

const projectPath = "/api/desk/portfolio/projects";
type ProjectRoute = DeskApiRouteTypes[`POST ${typeof projectPath}`];
export type ProjectSubmission = ProjectRoute["request"];
export type HierarchyData = NonNullable<Catalog["portfolio"]>;
const reviewHeaders = { "X-Desk-Wall-Reviews": "1" };
const cadence = oneOf({ weekly: true, monthly: true, quarterly: true });

const bool = (v: unknown) => typeof v === "boolean";
const instant = (v: unknown) => text(v) && date(v.slice(0, 10)) &&
  /^T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?Z$/.test(v.slice(10)) && Date.parse(v) >= 0;
const positive = (v: unknown) => time(v) && v > 0;
const nonnegative = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;
const warning = { "at-risk": true, "off-track": true } as const;
const rule = shape({ id, unit: text, threshold: Number.isFinite, tolerance: nonnegative, graceHours: time, signal: oneOf(warning) });
const inputs = {
  schedule: shape({ type: oneOf({ schedule: true }), once: optional(date), cadence: optional(cadence) }),
  review: shape({ type: oneOf({ review: true }), at: instant }),
  assessment: shape({ type: oneOf({ assessment: true }), at: instant, status: v => v === null || oneOf({ ...warning, "on-track": true })(v) }),
  metric: shape({ type: oneOf({ metric: true }), measurement: id, direction: oneOf({ higher: true, lower: true }),
    baselineAt: optional(instant), sensor: optional(shape({ name: id, freshHours: positive, overrideHours: optional(positive) })) }),
  sample: shape({ type: oneOf({ sample: true }), at: instant, measurement: id, value: Number.isFinite, unit: text }),
  availability: shape({ type: oneOf({ availability: true }), at: instant, measurement: id, available: bool }),
  rule: shape({ type: oneOf({ rule: true }), measurement: id, confirmed: v => v === true, rule: v => v === null || rule(v) }),
} satisfies Record<Observation["type"], (v: unknown) => boolean>;
const share = arrayOf(oneOf({ public: true, office: true }));
const edge = { from: id, to: id, share, primary: bool, weight: optional(nonnegative) };
const base = { id, share, title: text };
const states = { active: true, draft: true, paused: true } as const;
const project = shape({ ...base, kind: oneOf({ project: true }), source: oneOf({ threva: true }),
  lifecycle: oneOf({ ...states, completed: true, archived: true }) });
const objective = shape({ ...base, kind: oneOf({ mission: true, goal: true }), source: oneOf({ soma: true }),
  lifecycle: oneOf({ ...states, unknown: true, dropped: true, achieved: true }) });
const ready = oneOf({ ready: true, unavailable: true });
const review = shape<ReviewSchedule>({
  id, cadence, lastReview: optional(instant), nextReview: optional(date), once: optional(date), overdue: bool,
});
const revision = (value: unknown) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const projectId = (value: unknown) => typeof value === "string" && /^P[A-Za-z0-9_-]{1,127}$/.test(value);
const goalIds = arrayOf(value => typeof value === "string" && /^G[0-9]{1,127}$/.test(value));
const weight = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v > 0;
const strategicProject = shape<HierarchyData["projects"][number]>({
  id: projectId, title: text, lifecycle: oneOf({ ...states, completed: true, archived: true }),
  parent: v => v === null || projectId(v), contributesTo: arrayOf(projectId),
  addGoals: goalIds, excludeGoals: goalIds, effectiveGoals: goalIds,
  mode: optional(oneOf({ activity: true, equal: true, weighted: true })),
  directWeight: optional(weight), weights: optional(v => object(v) && Object.entries(v).every(([key, n]) => projectId(key) && weight(n))),
});
const hierarchy = shape<HierarchyData>({
  ...discoveryFields, status: ready, projects: arrayOf(strategicProject),
  editor: optional(shape({ revision, requiresUpgrade: optional(v => v === 1) })),
});
const receipt = shape<ProjectRoute["response"]>({
  status: oneOf({ applied: true, replayed: true }),
  receipt: shape({ requestId: id, projectId, previousRevision: revision, revision, appliedAt: instant }),
});
function validProjects(data: HierarchyData) {
  if ((data.discovery && !data.editor) || ((data.health || data.work !== undefined) && !data.discovery)) return false;
  if (data.status === "unavailable") return !data.editor && data.projects.length === 0;
  const parents = new Map(data.projects.map(row => [row.id, row.parent]));
  if (data.projects.length > 1024 || parents.size !== data.projects.length) return false;
  const rooted = new Set<string>();
  for (const row of data.projects) {
    const targets = row.parent === null ? row.contributesTo : [row.parent, ...row.contributesTo];
    if (targets.some(id => id === row.id || !parents.has(id)) || new Set(targets).size !== targets.length) return false;
    const branch = new Set<string>();
    let current: string | null = row.id;
    while (current !== null && !rooted.has(current)) {
      if (branch.has(current)) return false;
      branch.add(current);
      current = parents.get(current) ?? null;
    }
    for (const id of branch) rooted.add(id);
  }
  return true;
}
const catalog = shape<Catalog>({
  portfolio: optional(v => hierarchy(v) && validProjects(v)),
  reviewSchedules: optional(arrayOf(review)),
  version: v => typeof v === "string" && /^[a-f0-9]{64}$/.test(v),
  revision: time,
  coverage: shape({ goals: ready, missions: ready, projects: ready }),
  records: arrayOf(v => project(v) || objective(v)),
  assignments: arrayOf(shape(edge)),
  links: arrayOf(shape({ ...edge, origin: oneOf({ native: true, confirmed: true }) })),
  publications: arrayOf(shape({ id, share, active: bool })),
  memberships: arrayOf(shape({ id, share, active: bool, goal: id })),
  history: arrayOf(shape({ id, input: v => object(v) && typeof v.type === "string" &&
    Object.hasOwn(inputs, v.type) && inputs[v.type as Observation["type"]](v) })),
});

function validProjectReferences({ portfolio, coverage, records }: Catalog) {
  if (portfolio?.status !== "ready") return true;
  if (coverage.goals !== "ready" || coverage.projects !== "ready") return false;
  const goals = new Set(records.filter(row => row.kind === "goal").map(row => row.id));
  const existing = new Set(records.map(row => row.id));
  return portfolio.projects.every(row => !existing.has(row.id) &&
    [...row.addGoals, ...row.excludeGoals, ...row.effectiveGoals].every(id => goals.has(id)));
}

function validSchedules({ reviewSchedules, records }: Catalog): boolean {
  if (!reviewSchedules) return true;
  if (reviewSchedules.length !== records.length) return false;
  const seen = new Set<string>();
  return reviewSchedules.every((row, index) => {
    if (row.id !== records[index].id || seen.has(row.id)) return false;
    seen.add(row.id);
    const hasDueDate = row.nextReview !== undefined;
    return hasDueDate === (row.once !== undefined || row.lastReview !== undefined) &&
      (row.once === undefined || row.once === row.nextReview) && (!row.overdue || hasDueDate);
  });
}

export function portfolioClient(send: Fetch) {
  async function request<T>(url: string, init: RequestInit, valid: (data: unknown) => data is T): Promise<Result<T>> {
    try {
      const response = await send(url, { ...init, cache: "no-store", mode: "same-origin", redirect: "error" });
      if (!response.ok) return { ok: false, status: response.status, message: null };
      const data: unknown = await response.json();
      if (valid(data)) return { ok: true, data };
    } catch (error) {
      if (!(error instanceof Error)) throw error;
    }
    return { ok: false, status: 0, message: null };
  }
  const readCatalog = (init: RequestInit) => request(path, init, (data): data is Catalog =>
    catalog(data) && validSchedules(data) && validProjectReferences(data));
  const discoveryHeaders = (days: number) => ({
    "X-Desk-Portfolio": "1", "X-Desk-Discovery": "1", "X-Desk-Releases": "1", "X-Desk-Health": String(days),
  });
  return {
    read: (days = 7) => readCatalog({ method: "GET", headers: { ...reviewHeaders, ...discoveryHeaders(days) } }),
    async discover(action: DiscoveryAction, expectedVersion: string, days: number, requestId: RequestId) {
      const result = await request(discoveryPath, {
        method: "POST",
        headers: { "content-type": "application/json", "X-Request-Id": requestId, ...discoveryHeaders(days) },
        body: JSON.stringify({ action, expectedVersion, approved: true }),
      }, discoveryResult);
      if (!result.ok) return result.status;
      return result.data.receipt.requestId === requestId ? 200 : 0;
    },
    submitProject: (input: ProjectSubmission, requestId: RequestId) => request(projectPath, {
      method: "POST", headers: { "content-type": "application/json", "X-Request-Id": requestId },
      body: JSON.stringify(input),
    }, (data): data is ProjectRoute["response"] => receipt(data) && data.receipt.requestId === requestId &&
      data.receipt.projectId === input.project.id && data.receipt.previousRevision === input.expectedRevision),
    write: (edit: Edit, requestId: RequestId) => readCatalog({
      method: "POST", headers: { ...reviewHeaders, "content-type": "application/json", "X-Request-Id": requestId },
      body: JSON.stringify(edit),
    }),
  };
}
