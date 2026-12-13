import type { DeskEvent, DeskItem, DeskView } from "@desk/types";
import { meetingCard } from "../queue/around";
import { isAgentItem, isInterrupting, type Entry } from "../queue/order";

export interface Briefing {
  judgment?: Pick<DeskItem, "title" | "why" | "dueAt" | "dueFrom"> & { key: string };
  meeting?: { title: string; at: number; key?: string };
  working: number;
  deferred?: { title: string; until: string };
  failed: string[];
  stale: string[];
  missing: string[];
  calendarUnknown: boolean;
}

function fresh(item: DeskItem): boolean {
  return !item.freshness || item.freshness === "fresh";
}

function current(item: DeskItem): boolean {
  return item.interrupt?.delivery !== "held" && fresh(item);
}

function needsAttention(item: DeskItem): boolean {
  return current(item) && !item.readOnly && !item.checking && item.attention !== "update"
    && (item.urgency === "now" || item.urgency === "today")
    && (isAgentItem(item) || (item.attention === "action" && item.kind !== "meeting"));
}

export function briefing(view: DeskView, queue: readonly Entry[], now: number): Briefing {
  const failed = view.sources?.filter(source => !source.ok).map(source => source.id) ?? [];
  const cards = new Map(queue.flatMap(entry => "item" in entry ? [[entry.item.key, entry] as const] : []));
  const interrupted = view.items.some(item => isInterrupting(item) && cards.has(item.key));
  const reachable = (item: DeskItem) => !interrupted || isInterrupting(item);
  const judgment = view.items.find(item => needsAttention(item) && !failed.includes(item.source) && reachable(item) && cards.has(item.key));
  const key = judgment && cards.get(judgment.key)?.k;

  const calendars = view.calendarAvailability?.sources.filter(s => s.kind !== "attention") ?? [];
  const stale: string[] = [];
  const missing: string[] = [];
  for (const source of calendars) {
    if (source.kind === "unknown" && source.reasonPhrase.code === "calendar.stale") stale.push(source.id);
    else if (source.kind === "unknown" || source.from > now || source.to <= now) missing.push(source.id);
  }
  const bySource = new Map(calendars.map(source => [source.id, source]));
  const failures = new Set(failed);
  const supported = (id: string | undefined, at: number) => {
    if (!id) return true;
    const source = bySource.get(id);
    return !failures.has(id) && (!source || (source.kind === "calendar" && source.from <= at && at < source.to));
  };
  const byEvent = new Map(view.items.flatMap(item => item.kind === "meeting" && item.eventKey ? [[item.eventKey, item] as const] : []));
  let event: DeskEvent | undefined;
  for (const candidate of view.today) {
    if (candidate.kind !== "meeting" || candidate.at < now || (event && candidate.at >= event.at)) continue;
    if (!supported(candidate.source, candidate.at)) continue;
    const item = byEvent.get(candidate.key);
    if (item && (!fresh(item) || !supported(item.source, candidate.at))) continue;
    event = candidate;
  }
  const card = event && meetingCard(queue, event.key);
  const meetingKey = card?.type === "soon" && current(card.item) && reachable(card.item) ? card.k : undefined;

  const deferred = view.deferred?.[0];
  return {
    judgment: judgment && key ? { key, title: judgment.title, why: judgment.why, dueAt: judgment.dueAt, dueFrom: judgment.dueFrom } : undefined,
    meeting: event ? { title: event.title, at: event.at, key: meetingKey } : undefined,
    working: view.agents?.working.length ?? 0,
    deferred: deferred && { title: deferred.title, until: deferred.until },
    failed,
    stale,
    missing,
    calendarUnknown: !calendars.length || stale.length > 0 || missing.length > 0,
  };
}
