import type { ReactNode } from "react";
import { safeHref } from "@desk/safe-link";
import type { DeskEvent, DeskView } from "@desk/types";
import { useI18n } from "./i18n";

export function dateInZone(at: number, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
}

export function visibleEvents(view: DeskView, events: DeskEvent[]) {
  const byId = new Map<string, boolean>();
  const byName = new Map<string, boolean>();
  const legacy = new Map<string, boolean>();
  const key = (source: string, value: string) => JSON.stringify([source, value]);
  const add = (index: Map<string, boolean>, id: string, enabled: boolean) => index.set(id, enabled || index.get(id) === true);
  for (const row of view.calendars ?? []) {
    add(byName, key(row.source, row.name), row.enabled);
    if (row.calendarId) add(byId, key(row.source, row.calendarId), row.enabled);
    else add(legacy, key(row.source, row.name), row.enabled);
  }
  const seen = new Set<string>();
  return events.filter(event => {
    if (seen.has(event.key)) return false;
    if (event.source !== undefined) {
      const id = event.calendarId ? byId.get(key(event.source, event.calendarId)) : undefined;
      const names = event.calendarId ? legacy : byName;
      const name = event.calendar === undefined ? undefined : names.get(key(event.source, event.calendar));
      if ((id === false || name === false) && !id && !name) return false;
    }
    seen.add(event.key);
    return true;
  });
}

export function calendarReport(view: DeskView | null, now?: number) {
  const rows = view?.calendars ?? [];
  const sources = view?.calendarAvailability?.sources ?? [];
  const failed = new Set(view?.sources?.filter(source => !source.ok).map(source => source.id));
  const off: string[] = [];
  const unavailable = new Set<string>();
  const stale = new Set<string>();
  const missing: string[] = [];
  const windows: { start: string; end: string }[] = [];
  const unknown = new Set<string>();
  const noWindow = new Set<string>();
  const bySource = new Map(sources.map(source => [source.id, source]));
  const selected = new Map<string, boolean>();
  for (const row of rows) {
    selected.set(row.source, row.enabled || selected.get(row.source) === true);
    const label = `${row.name} (${row.source})`;
    const source = bySource.get(row.source);
    if (!row.enabled) off.push(label);
    else if (!source || source.kind === "attention") unavailable.add(row.source);
    else if (source.kind === "calendar" && !source.calendars.includes(row.calendarId ?? row.name)) missing.push(label);
  }
  for (const source of sources) {
    if (source.kind === "attention" || selected.get(source.id) === false) continue;
    if (source.kind === "unknown" && source.reasonPhrase.code === "calendar.capability-unknown") unknown.add(source.id);
    else if (source.kind === "unknown" && source.reasonPhrase.code === "calendar.stale") stale.add(source.id);
    else if (failed.has(source.id) || source.kind === "unknown" || (now !== undefined && (now < source.from || now >= source.to))) unavailable.add(source.id);
    else windows.push({ start: dateInZone(source.from - 1, view?.timeZone), end: dateInZone(source.to, view?.timeZone) });
  }
  for (const events of [view?.today, view?.ahead, view?.calendarAvailability?.events]) {
    if (!events) continue;
    for (const event of events) {
      if ("kind" in event && event.kind !== "meeting" && event.kind !== "all-day") continue;
      if (event.source && selected.get(event.source) !== false && bySource.get(event.source)?.kind !== "calendar") noWindow.add(event.source);
    }
  }
  const partial = (date: string) => windows.some(({ start, end }) => date <= start || date >= end);
  const hasGap = (date: string) => !windows.length || partial(date);
  return { partial, off, unavailable: [...unavailable], stale: [...stale], missing, unknown: [...unknown], noWindow: [...noWindow], hasGap };
}

export function CalendarStatus({ report, briefed }: { report: ReturnType<typeof calendarReport>; briefed?: boolean }) {
  const { t } = useI18n();
  const keys = briefed ? ["off", "missing"] as const : ["off", "unavailable", "stale", "missing", "unknown", "noWindow"] as const;
  return <>{keys.map(key => report[key].length > 0 &&
    <p className="calendar-status" key={key}>{t(`calendar.${key}`, { names: report[key].join(", ") })}</p>)}</>;
}

export function Occurrence({ event, children, className }: { event: DeskEvent; children: ReactNode; className?: string }) {
  const { t } = useI18n();
  const href = safeHref(event.url);
  return <details className={className}>
    <summary>{children}</summary>
    <div className="event-detail">
      {[event.calendar, event.source].filter(Boolean).join(" · ")}
      {event.note && <p>{event.note}</p>}
      {href && <a href={href} target="_blank" rel="noopener noreferrer">{t("calendar.open")}</a>}
    </div>
  </details>;
}
