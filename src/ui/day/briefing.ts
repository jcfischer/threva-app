import type { DeskEvent, DeskItem, DeskView } from "@desk/types";
import { mailHealth } from "./mail-health";
import { calendarReport, dateInZone, visibleEvents } from "../calendar";
import { dayOrder, type DayOrder } from "../queue/day-off";
import { meetingCard } from "../queue/around";
import { agentShowsWhy } from "../cards/agent-body";
import { isAgentItem, isInterrupting, type Entry } from "../queue/order";

export interface Briefing {
  judgment?: Pick<DeskItem, "title" | "dueAt" | "dueFrom"> & { key: string; why?: string; plan?: "proposed" | "started" };
  allDay: string[];
  meeting?: { title: string; at: number; key?: string };
  working: number;
  deferred?: { title: string; until: string };
  failed: string[];
  unknown: string[];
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

function lead(queue: readonly Entry[], order: DayOrder | undefined, failed: Set<string>, interrupted: boolean): Briefing["judgment"] {
  const aside = new Set(order?.setAside.map(row => row.k));
  for (const entry of queue) {
    const key = entry.k;
    if (interrupted && (!("item" in entry) || !isInterrupting(entry.item))) continue;
    if (!interrupted && aside.has(key)) continue;
    if (entry.type === "task") return { key, title: entry.task.task.title, plan: "started" };
    if (entry.type === "proposal") {
      const proposed = order?.primary.find(row => row.proposed);
      if (proposed) return { key, title: proposed.title, plan: "proposed" };
      continue;
    }
    if (!("item" in entry) || (entry.type === "handoff" && entry.item.handoff?.state !== "failed")) continue;
    const item = entry.item;
    if (!needsAttention(item) || failed.has(item.source)) continue;
    return { key, title: item.title, why: isAgentItem(item) && !agentShowsWhy(item) ? undefined : item.why, dueAt: item.dueAt, dueFrom: item.dueFrom };
  }
}

export function briefing(view: DeskView, queue: readonly Entry[], now: number, order = dayOrder(view, null)): Briefing {
  const failures = new Set(view.sources?.filter(source => !source.ok).map(source => source.id));
  const interrupted = queue.some(entry => "item" in entry && isInterrupting(entry.item));
  const reachable = (item: DeskItem) => !interrupted || isInterrupting(item);
  const report = calendarReport(view, now);
  const stale = report.stale;
  const gaps = new Set([...report.unavailable, ...report.noWindow, ...(view.mailRound?.unavailable.calendar ?? [])]);
  for (const row of view.calendars ?? []) {
    if (row.enabled && report.unknown.includes(row.source)) gaps.add(row.source);
  }
  const missing = [...gaps].filter(id => !stale.includes(id));
  const reported = new Set([...stale, ...missing, ...mailHealth(view).problems.map(row => row.source)]);
  const failed = [...failures].filter(id => !reported.has(id));
  const unknown = report.unknown.filter(id => !reported.has(id) && !failures.has(id));
  const bySource = new Map(view.calendarAvailability?.sources.map(source => [source.id, source]));
  const supported = (id: string | undefined, at: number) => {
    if (!id) return true;
    const source = bySource.get(id);
    return !failures.has(id) && (!source || (source.kind === "calendar" && source.from <= at && at < source.to));
  };
  const byEvent = new Map(view.items.flatMap(item => item.kind === "meeting" && item.eventKey ? [[item.eventKey, item] as const] : []));
  let event: DeskEvent | undefined;
  const allDay: string[] = [];
  for (const candidate of visibleEvents(view, view.today)) {
    if (candidate.kind === "all-day") {
      const date = dateInZone(now, view.timeZone);
      const start = dateInZone(candidate.at, view.timeZone);
      if (start <= date && (candidate.end === undefined ? start === date : now < candidate.end)
        && supported(candidate.source, now)) allDay.push(candidate.title);
      continue;
    }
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
    judgment: lead(queue, order, failures, interrupted),
    allDay,
    meeting: event ? { title: event.title, at: event.at, key: meetingKey } : undefined,
    working: view.agents?.working.length ?? 0,
    deferred: deferred && { title: deferred.title, until: deferred.until },
    failed,
    unknown,
    stale,
    missing,
    calendarUnknown: !view.calendarAvailability?.sources.length || stale.length > 0 || missing.length > 0,
  };
}
