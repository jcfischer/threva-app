import type { DeskApiRouteTypes } from "@the-metafactory/cortex/desk-api";
import type { HierarchyData } from "./portfolio";
import { arrayOf, oneOf, optional, time } from "./validation";
import { shape, text } from "./wall-strategy";

export const discoveryPath = "/api/desk/portfolio/discovery";
type Route = DeskApiRouteTypes[`POST ${typeof discoveryPath}`];
export type DiscoveryAction = Route["request"]["action"];
export type Reading = NonNullable<HierarchyData["health"]>;
export type Discovery = NonNullable<HierarchyData["discovery"]>;
const bool = (value: unknown) => typeof value === "boolean";
const measure = (value: unknown) => value === null || Number.isFinite(value);
const status = oneOf({ "on-track": true, "at-risk": true, "off-track": true, unknown: true });
const project = shape<Reading["current"][number]>({
  id: text, status, progress: measure,
  signals: arrayOf(shape({ kind: oneOf({ progress: true, activity: true, blockers: true, milestone: true, goals: true }),
    status, value: measure, threshold: Number.isFinite })),
});
const health = shape<Reading>({
  current: arrayOf(project),
  preferences: arrayOf(shape({ project: text, milestoneDueAt: measure, lastActivityAt: measure, blockers: measure,
    thresholds: shape({ minimumProgress: Number.isFinite, minimumGoalShare: Number.isFinite,
      maxIdleDays: time, maxBlockers: time, graceDays: time }) })),
  rollups: v => v === null || arrayOf(shape({ id: text, total: time, completed: time, unknown: time, progress: measure }))(v),
  events: arrayOf(shape({ at: time, requestId: text, membershipChanged: arrayOf(text),
    kind: oneOf({ refresh: true, review: true, health: true, rule: true, override: true }) })),
  history: arrayOf(shape({ at: time, projects: arrayOf(project) })),
  comparison: v => v === null || shape({ from: time, to: time, changes: arrayOf(shape({
    id: text, before: status, after: status, delta: measure,
  })) })(v),
});
const suggestion = shape<Discovery["inbox"][number]>({
  id: text, source: text, title: text, work: optional(text), project: optional(text),
  kind: oneOf({ assignment: true, project: true, stale: true }),
});
const discovery = shape<Discovery>({
  releases: optional(arrayOf(shape({ project: text, audience: oneOf({ public: true, office: true, personal: true }),
    fields: arrayOf(oneOf({ title: true, health: true, progress: true, trend: true, attention: true })), work: arrayOf(text) }))),
  version: text,
  sources: arrayOf(shape({ source: text, status: oneOf({ ready: true, partial: true }), canContinue: bool, observedAt: time })),
  rules: arrayOf(shape({ source: text, project: text, map: optional(time), label: optional(text), pathPrefix: optional(text) })),
  overrides: arrayOf(shape({ source: text, work: text, project: text, mode: oneOf({ include: true, exclude: true }) })),
  inbox: arrayOf(suggestion), decisions: arrayOf(shape({
    suggestion, decision: oneOf({ accept: true, reject: true }), project: optional(text), requestId: text, at: time,
  })),
});
const work = (v: unknown) => v === null || arrayOf(shape({
  id: text, source: text, title: text, completed: value => value === null || bool(value), projects: arrayOf(text),
}))(v);
export const discoveryFields = { discovery: optional(discovery), health: optional(health), work: optional(work) };
export const discoveryResult = shape<Route["response"]>({
  discovery, health: optional(health), work, receipt: shape({ requestId: text, at: time, replayed: bool }),
});
