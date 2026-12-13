import type { WallSnapshot } from "./wall";
import { arrayOf, oneOf, optional, time } from "./validation";
import { shape, text, unique } from "./wall-strategy";

type Release = NonNullable<WallSnapshot["portfolio"]>;
const fraction = (v: unknown) => v === null || (typeof v === "number" && v >= 0 && v <= 1);
const project = shape<Release["projects"][number]>({
  id: text, title: text, parent: v => v === null || text(v), contributesTo: arrayOf(text),
  progress: optional(shape({ total: time, completed: time, unknown: time, progress: fraction })),
  health: optional(shape({
    status: oneOf({ "on-track": true, "at-risk": true, "off-track": true, unknown: true }),
    reasons: arrayOf(oneOf({ progress: true, activity: true, blockers: true, milestone: true })),
  })),
  trends: optional(arrayOf(shape({ days: v => v === 1 || v === 7 || v === 30,
    delta: v => v === null || (typeof v === "number" && Math.abs(v) <= 1) }))),
  attentionMinutes: optional(v => v === null || time(v)),
});
const release = shape<Release>({ version: v => v === 1, projects: arrayOf(project) });
export function wallProjects(value: unknown): value is Release {
  if (!release(value) || value.projects.length > 1024) return false;
  const byId = new Map(value.projects.map(row => [row.id, row]));
  if (byId.size !== value.projects.length) return false;
  const validated = new Set<string>();
  for (const row of value.projects) {
    if (!unique(row.contributesTo) || row.contributesTo.some(id => id === row.id || !byId.has(id))) return false;
    if (row.progress && row.progress.unknown + row.progress.completed > row.progress.total) return false;
    if (!row.progress && (row.health || row.trends)) return false;
    if (row.trends && new Set(row.trends.map(trend => trend.days)).size !== row.trends.length) return false;
    if (validated.has(row.id)) continue;
    let current = row;
    const seen = new Set([row.id]);
    while (current.parent !== null && !validated.has(current.parent)) {
      const parent = byId.get(current.parent);
      if (!parent || seen.has(parent.id)) return false;
      seen.add(parent.id);
      current = parent;
    }
    for (const id of seen) validated.add(id);
  }
  return true;
}
