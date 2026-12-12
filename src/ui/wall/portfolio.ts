import type { WallSnapshot } from "@desk/wall";

export type Strategy = NonNullable<WallSnapshot["strategy"]>;
export type RecordRow = Strategy["records"][number];
export const kinds = { missions: "mission", goals: "goal", projects: "project" } as const;

function connected(id: string, links: Strategy["links"]) {
  const result = new Set([id]);
  for (const side of ["from", "to"] as const) {
    const adjacent = Map.groupBy(links, edge => edge[side]);
    const path = new Set([id]);
    for (const key of path) {
      for (const edge of adjacent.get(key) ?? []) {
        const next = side === "from" ? edge.to : edge.from;
        path.add(next);
        result.add(next);
      }
    }
  }
  return result;
}

export function firstPortfolioPanel(panels: WallSnapshot["panels"]) {
  return panels.find(panel => Object.hasOwn(kinds, panel.id)) ?? panels.find(panel => panel.id === "exceptions");
}

export function portfolio({ strategy, panels, operational, audience }: WallSnapshot, selection?: string) {
  if (!strategy || !firstPortfolioPanel(panels)) return;
  const visible = new Set(panels.map(p => p.id));
  const offered = strategy.records.filter(row => visible.has(`${row.kind}s`));
  const selected = offered.find(row => row.id === selection);
  const shown = new Set(offered.map(row => row.id));
  const links = strategy.links.filter(edge => shown.has(edge.from) && shown.has(edge.to));
  const related = selected && connected(selected.id, links);
  const records = offered.filter(row => !related || related.has(row.id));
  const nodes = new Map(records.map(row => [row.id, row]));
  const edges = links.filter(edge => nodes.has(edge.from) && nodes.has(edge.to));
  const work = strategy.work.filter(row => !related || row.projects.some(id => nodes.has(id)));
  const jobs = new Set(work.map(row => row.kind + "/" + row.id));
  const exceptions = strategy.exceptions.filter(row => !related || !!row.source ||
    (!!row.record && nodes.has(row.record)) || (row.work && jobs.has(row.work.kind + "/" + row.work.id)));
  const live = audience === "personal" && (visible.has("projects") || visible.has("live-work")) ? operational.liveWork : undefined;
  const runs = live?.runs.filter(run => jobs.has("run/" + run.id));
  return { visible, selected, records, nodes, edges, work, exceptions, live, runs };
}

export type Portfolio = NonNullable<ReturnType<typeof portfolio>>;
export interface Interaction {
  data: Portfolio;
  choose: (id?: string) => void;
}
