import type { ReactNode } from "react";
import { safeHref } from "@desk/safe-link";
import type { DeskEvent, DeskView } from "@desk/types";
import { useI18n } from "./i18n";

export function dateInZone(at: number, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
}

export function visibleEvents(view: DeskView, events: DeskEvent[]) {
  const seen = new Set<string>();
  return events.filter(event => {
    if (seen.has(event.key)) return false;
    const matches = view.calendars?.filter(row => row.source === event.source && (row.calendarId && event.calendarId
      ? row.calendarId === event.calendarId
      : row.name === event.calendar));
    if (matches?.length && matches.every(row => !row.enabled)) return false;
    seen.add(event.key);
    return true;
  });
}

export function calendarReport(view: DeskView | null) {
  const rows = view?.calendars ?? [];
  const sources = view?.calendarAvailability?.sources ?? [];
  const failed = new Set(view?.sources?.filter(source => !source.ok).map(source => source.id));
  const off: string[] = [];
  const unavailable = new Set<string>();
  const stale = new Set<string>();
  const missing: string[] = [];
  const windows: { start: string; end: string }[] = [];
  for (const source of sources) {
    const selected = rows.filter(row => row.source === source.id);
    if (selected.length && !selected.some(row => row.enabled)) continue;
    if (source.kind === "attention") continue;
    if (source.kind === "unknown" && source.reasonPhrase.code === "calendar.capability-unknown" && !selected.length &&
      !view?.calendarAvailability?.events.some(event => event.source === source.id) &&
      !view?.today.some(event => event.source === source.id) && !view?.ahead?.some(event => event.source === source.id)) continue;
    if (source.kind === "unknown" && source.reasonPhrase.code === "calendar.stale") stale.add(source.id);
    else if (failed.has(source.id) || source.kind === "unknown") unavailable.add(source.id);
    else windows.push({ start: dateInZone(source.from - 1, view?.timeZone), end: dateInZone(source.to, view?.timeZone) });
  }
  for (const row of rows) {
    const label = `${row.name} (${row.source})`;
    const source = sources.find(s => s.id === row.source);
    if (!row.enabled) off.push(label);
    else if (!source || source.kind === "attention") unavailable.add(row.source);
    else if (source.kind === "calendar" && !source.calendars.includes(row.calendarId ?? row.name)) missing.push(label);
  }
  const complete = (date: string) => !missing.length && !unavailable.size && !stale.size && windows.length > 0 &&
    windows.every(({ start, end }) => start < date && date < end);
  return { off, unavailable: [...unavailable], stale: [...stale], missing, complete };
}

export function CalendarStatus({ report }: { report: ReturnType<typeof calendarReport> }) {
  const { t } = useI18n();
  return <>{(["off", "unavailable", "stale", "missing"] as const).map(key => report[key].length > 0 &&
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
