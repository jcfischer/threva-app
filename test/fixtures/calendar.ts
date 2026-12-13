import type { DeskEvent, DeskView } from "@desk/types";
import { view } from "./desk";

export const sunday = "2026-10-25";
export const visit = "https://calendar.example.test/visit";
const now = Date.parse("2026-10-25T10:00+01:00");
const from = Date.parse("2026-10-25T00:00+02:00");
const to = Date.parse("2026-10-30T00:00+01:00");
const at = Date.parse("2026-10-25T23:30+01:00");

export function calendarDesk(enabled = true, disconnected = false): DeskView {
  const secondary: DeskEvent = { key: "a:two:visit", source: "a", calendarId: "two", calendar: "Family", kind: "meeting", title: "Visit", at, end: at + 900000, url: visit };
  const other = { ...secondary, key: "b:two:visit", source: "b", title: "Walk", url: "javascript:alert(1)" };
  const moved = Date.parse("2026-10-26T00:10+01:00");
  const calendar = (source: string, calendarId: string, name: string, show = true) => ({ source, calendarId, name, enabled: show, color: "#998877" });
  const coverage = (id: string, calendars: string[]) => ({ kind: "calendar" as const, id, from, to, readAt: now, provenance: "fixture", calendars });
  return view({
    generatedAt: now, timeZone: "Europe/Zurich",
    calendars: [calendar("a", "one", "Main"), calendar("a", "two", "Family", enabled), calendar("b", "two", "Family")],
    calendarAvailability: { events: [], sources: [
      disconnected ? { id: "a", kind: "unknown", reasonPhrase: { code: "calendar.source-unavailable", params: { source: "a" } } } : coverage("a", enabled ? ["one", "two"] : ["one"]),
      coverage("b", ["two"]),
    ] },
    today: [secondary, other, secondary],
    ahead: [secondary, { ...secondary, key: "a:two:moved", title: "Moved", at: moved, end: moved + 900000 }],
  });
}

export function fixtureCalendar(desk: DeskView, source: string, calendarId: string) {
  const row = desk.calendars?.find(candidate => candidate.source === source && candidate.calendarId === calendarId);
  if (!row) throw new Error(`Missing fixture calendar ${source}/${calendarId}`);
  return row;
}

export function fixtureSource(desk: DeskView, id: string) {
  const source = desk.calendarAvailability?.sources.find(candidate => candidate.id === id);
  if (!source) throw new Error(`Missing fixture source ${id}`);
  return source;
}

export function markStale(desk: DeskView, id: string) {
  const sources = desk.calendarAvailability?.sources;
  if (!sources) throw new Error(`Missing fixture source ${id}`);
  const index = sources.indexOf(fixtureSource(desk, id));
  sources[index] = { id, kind: "unknown", reasonPhrase: { code: "calendar.stale", params: { source: id } } };
}

export function fixtureVisit(desk: DeskView) {
  const event = desk.today.find(candidate => candidate.key === "a:two:visit");
  if (!event) throw new Error("Missing fixture occurrence a:two:visit");
  return event;
}
