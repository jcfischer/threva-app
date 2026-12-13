import type { Catalog } from "@desk/portfolio";
import type { PlanningView } from "@desk/planning";
import type { AreaReview } from "@the-metafactory/cortex/desk-api";

export const balanceRows: AreaReview[] = [
  { areaId: "area:me", areaTitle: "Me", actualShare: 0.96, targetShare: 0.5, completions: 24 },
  { areaId: "area:study", areaTitle: "Learning", actualShare: 0.04, targetShare: 0.3, completions: 1 },
  { areaId: "area:work", areaTitle: "Work", actualShare: 0, targetShare: 0.2, completions: 0 },
];

export const version = "c".repeat(64);
export const catalog: Catalog = {
  version, revision: 0, coverage: { goals: "ready", projects: "ready", missions: "ready" },
  links: [], assignments: [], history: [], publications: [], memberships: [], records: [],
  portfolio: { status: "ready", editor: { revision: version },
    projects: [{ id: "P1", title: "Library", parent: null, contributesTo: [], effectiveGoals: [], lifecycle: "active", addGoals: [], excludeGoals: [] }],
    discovery: { version, sources: [], rules: [], overrides: [], inbox: [], decisions: [] }, work: null },
};
export const snapshot: PlanningView = {
  version, approved: null, actuals: null, scenario: null, comparison: null, approvals: [], handoff: null, enforcement: false,
  balance: [{ areaId: "area:study", areaTitle: "Learning", actualShare: 0.3, targetShare: 0.4, completions: 7 }],
};
