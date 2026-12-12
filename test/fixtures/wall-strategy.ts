import type { WallSnapshot } from "@desk/wall";

export function serviceWall(): WallSnapshot {
  const at = "2026-12-12T09:00:00Z";
  const now = Date.parse(at);
  const base = { lifecycle: "active", overdue: false, assessment: "unknown" } as const;
  const goal = { ...base, kind: "goal", source: "soma", cadence: "monthly" } as const;
  const project = { ...base, kind: "project", source: "threva", cadence: "weekly" } as const;
  return {
    version: 1, audience: "personal", observedAt: now, expiresAt: now + 30_000,
    panels: [
      { id: "missions", x: 0, y: 0, w: 4, h: 3 },
      { id: "goals", x: 4, y: 0, w: 4, h: 3 },
      { id: "projects", x: 8, y: 0, w: 4, h: 3 },
      { id: "exceptions", x: 0, y: 3, w: 12, h: 3 },
    ],
    operational: {
      coverage: { desk: "ready", myDay: "ready", calendar: "ready", studio: "ready", live: "unavailable", placement: "unavailable" },
      needsYou: [], now: null, comingUp: [], liveWork: null, placement: null,
    },
    strategy: {
      view: "portfolio", comparison: "baseline", timeZone: "UTC", horizon: "today",
      coverage: { missions: "ready", goals: "ready", projects: "ready", measurements: "partial" },
      records: [
        { ...base, id: "m1", title: "Improve service", kind: "mission", source: "soma", cadence: "quarterly", nextReview: "2027-01-01" },
        { ...goal, id: "g1", title: "Reduce response time", assessment: "on-track", assessedAt: at, overdue: true, nextReview: "2026-12-10" },
        { ...goal, id: "g2", title: "Build trust", nextReview: "2027-01-10" },
        { ...project, id: "p1", title: "Service desk" },
        { ...project, id: "p2", title: "Field study" },
      ],
      links: [
        { from: "g1", to: "m1", primary: true, origin: "native" },
        { from: "g2", to: "m1", primary: true, origin: "native" },
        { from: "p1", to: "g1", primary: true, origin: "confirmed" },
        { from: "p1", to: "g2", primary: false, origin: "confirmed" },
      ],
      measurements: [
        {
          id: "r1", goal: "g1", source: "service", direction: "lower", state: "fresh",
          at, value: 12, unit: "min", ruleId: "rule1", discrepancy: true, signal: "at-risk",
          trend: "worsening", delta: 2, baseline: { at: "2026-12-05T09:00:00Z", value: 10, unit: "min", period: "baseline" },
        },
        { id: "r2", goal: "g1", source: "survey", direction: "higher", state: "stale", last: { at: "2026-10-01T09:00:00Z", value: 4, unit: "points" } },
        { id: "r3", goal: "g1", source: "audit", direction: "higher", state: "never-measured", available: false },
        { id: "r4", goal: "g2", source: "manual", direction: "higher", state: "never-measured" },
      ],
      rules: [{
        id: "rule1", measurement: "r1", approved: true, signal: "at-risk", condition: "Above 10 min",
        threshold: 10, tolerance: 0, graceHours: 0, unit: "min",
      }],
      work: [], needsYou: [],
      exceptions: [
        { record: "g1", severity: "warning", reason: "overdue-review" },
        { record: "g1", severity: "warning", reason: "worsening-trend", measurement: "r1" },
        { record: "g1", severity: "warning", reason: "at-risk", measurement: "r1", ruleId: "rule1" },
        { record: "g1", severity: "attention", reason: "assessment-disagreement", measurement: "r1", ruleId: "rule1" },
        { record: "g1", severity: "attention", reason: "stale", measurement: "r2" },
        { record: "g1", severity: "attention", reason: "never-measured", measurement: "r3" },
        { record: "g1", severity: "attention", reason: "unavailable", measurement: "r3" },
        { record: "g2", severity: "attention", reason: "never-measured", measurement: "r4" },
        { record: "p2", severity: "informational", reason: "unlinked-project" },
      ],
      totals: { mission: 1, goal: 2, project: 2, work: 0 },
      rollups: [
        { id: "m1", goals: 2, projects: 1, work: 0 },
        { id: "g1", goals: 0, projects: 1, work: 0 },
        { id: "g2", goals: 0, projects: 1, work: 0 },
        { id: "p1", goals: 0, projects: 0, work: 0 },
        { id: "p2", goals: 0, projects: 0, work: 0 },
      ],
    },
  };
}
