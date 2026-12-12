import type { WallOperational, WallPanelId, WallSelection, WallSnapshot } from "@the-metafactory/cortex/desk-api";
import { evidenceTarget, liveWorkResult } from "./live-work";
import { placementResult } from "./placement";
import { arrayOf, id, oneOf, optional, time } from "./validation";
import { date, isStrategy, shape, text, unique, validStrategy } from "./wall-strategy";

export const MAX_WALL_LEASE_MS = 30_000;

const evidenceLink = (value: unknown) => text(value) && value.startsWith("https://github.com/") && evidenceTarget(value);
const item = { id, title: text };
const todo = { ...item, context: arrayOf(text), dueDate: optional(date) };
const now = shape({ ...todo, selection: oneOf({ manual: true, suggested: true, unverified: true }) });
const meeting = shape({ ...item, kind: oneOf({ meeting: true }), start: time, end: time });
const task = shape({ ...todo, kind: oneOf({ todo: true }) });
const coverage = oneOf({ ready: true, partial: true, unavailable: true, withheld: true });
const operational = shape<WallOperational>({
  coverage: shape({ desk: coverage, myDay: coverage, calendar: coverage, studio: coverage, live: coverage, placement: coverage }),
  needsYou: arrayOf(shape({ ...item, kind: oneOf({
    decision: true, grilling: true, escalation: true, "agent-failed": true, "agent-blocked": true,
    "mail-handoff": true, "task-handoff": true, thread: true, run: true,
  }) })),
  now: value => value === null || now(value),
  comingUp: arrayOf(value => meeting(value) || task(value)),
  liveWork: data => data === null || liveWorkResult({ ok: true, data }).ok,
  placement: data => data === null || placementResult({ ok: true, data }).ok,
});

const shared = { missions: true, goals: true, projects: true, exceptions: true } as const;
const panelId = oneOf({
  ...shared, "needs-you": true, now: true, "coming-up": true, "live-work": true,
} satisfies Record<WallPanelId, true>);

const snapshot = shape<WallSnapshot>({
  version: value => value === 1,
  observedAt: time, expiresAt: time, audience: oneOf({ public: true, office: true, personal: true }),
  panels: arrayOf(shape({ id: panelId, x: time, y: time, w: time, h: time })),
  operational, strategy: value => value === null || isStrategy(value),
});

function validPanels({ panels, audience }: WallSnapshot) {
  return (panels.length > 0 || audience !== "personal") && panels.length <= 8 && unique(panels.map(p => p.id)) &&
    panels.every((p, i) => (audience === "personal" || Object.hasOwn(shared, p.id)) &&
      p.w >= 3 && p.h >= 2 && p.x + p.w <= 12 && p.y + p.h <= 6 &&
      panels.slice(0, i).every(q => q.y + q.h <= p.y ||
        (q.y <= p.y && (q.x + q.w <= p.x || (q.y < p.y && p.x + p.w <= q.x)))));
}

function validOperational(op: WallOperational, personal: boolean) {
  const { coverage, needsYou, now, comingUp, liveWork, placement } = op;
  if (!personal) return Object.values(coverage).every(state => state === "withheld") &&
    !needsYou.length && !now && !comingUp.length && !liveWork && !placement;
  if (Object.values(coverage).includes("withheld") || !unique(needsYou.map(r => r.id)) || !unique(comingUp.map(r => r.id))) return false;
  if (now && !comingUp.some(row => row.kind === "todo" && row.id === now.id)) return false;
  if (comingUp.some(row => row.kind === "meeting" && row.end <= row.start)) return false;
  const waiting = new Set(liveWork?.runs.filter(run => run.state === "waiting" && run.waitingOn === "principal").map(run => run.id));
  if (needsYou.some(row => row.kind === "run" && !waiting.has(row.id))) return false;
  return !liveWork?.runs.some(run => !!run.openSession ||
    run.criteria?.some(row => row.evidence?.href && !evidenceLink(row.evidence.href)));
}

function validWork({ operational, strategy }: WallSnapshot) {
  if (!strategy) return true;
  const tasks = new Set<string>();
  const meetings = new Set<string>();
  for (const row of operational.comingUp) (row.kind === "todo" ? tasks : meetings).add(row.id);
  const runs = new Map(operational.liveWork?.runs.map(run => [run.id, run]));
  return [...strategy.work, ...strategy.needsYou].every(row => {
    if (row.kind === "task") return tasks.has(row.id) && !row.attentionKey;
    if (row.kind === "meeting") return meetings.has(row.id) && !row.attentionKey;
    const run = runs.get(row.id);
    return !!run && (!row.attentionKey ||
      (run.state === "waiting" && run.waitingOn === "principal" && row.attentionKey === run.attentionKey));
  });
}

export function validWall(value: unknown, query: WallSelection, at: number): value is WallSnapshot {
  if (!snapshot(value)) return false;
  const { observedAt, expiresAt, audience, strategy, operational } = value;
  return observedAt <= at && at < expiresAt && expiresAt - observedAt <= MAX_WALL_LEASE_MS &&
    validPanels(value) && validOperational(operational, audience === "personal") &&
    validWork(value) && (!strategy || validStrategy(strategy, audience === "personal", query));
}
