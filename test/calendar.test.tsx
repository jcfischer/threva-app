import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { DeskView } from "@desk/types";
import { TimelineView } from "../src/ui/day/timeline-view";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { WeekView } from "../src/ui/week/view";
import { calendarDesk, fixtureCalendar, fixtureSource, fixtureVisit, markStale, visit } from "./fixtures/calendar";

function surfaces(view: DeskView) {
  return [
    <TimelineView view={view} clock={{ now: view.generatedAt, evening: view.generatedAt + 3600000 }} />,
    <WeekView state={{ view, studio: null, error: null }} onOpenRow={() => undefined} />,
  ].map(node => renderToStaticMarkup(<I18nProvider value={createI18n("en")}>{node}</I18nProvider>));
}

test("Day and Week open the same secondary occurrence once and keep other providers", () => {
  for (const html of surfaces(calendarDesk())) {
    expect(html.match(/Visit/g)).toHaveLength(1);
    expect(html).toContain(visit);
    expect(html).toContain("Walk");
    expect(html).not.toContain("javascript:");
  }
});
test("off is scoped to one calendar of one provider", () => {
  for (const html of surfaces(calendarDesk(false))) {
    expect(html).not.toContain("Visit");
    expect(html).not.toContain("Moved");
    expect(html).toContain("Walk");
    expect(html).toContain("Off");
    expect(html).not.toContain("Unavailable");
  }
});
test("unavailable preserves supplied meetings", () => {
  for (const html of surfaces(calendarDesk(true, true))) {
    expect(html).toContain("Unavailable");
    expect(html).toContain("Visit");
  }
});
test("five covered dates spanning DST leave two unverified dates", () => {
  const [, week] = surfaces(calendarDesk());
  expect(week?.match(/Coverage incomplete/g)).toHaveLength(2);
  expect(week).not.toContain("Nothing booked");
  expect(week.match(/No events shown/g)).toHaveLength(3);
});

test("unclassified readers with no calendar evidence do not erase valid coverage", () => {
  const desk = calendarDesk();
  desk.calendarAvailability!.sources.push({ kind: "unknown", id: "other", reasonPhrase: { code: "calendar.capability-unknown", params: { source: "other" } } });
  const [day, week] = surfaces(desk);
  expect(day).not.toContain("Unavailable");
  expect(day).toContain("Calendar capability unknown · other");
  expect(week).toContain("Calendar capability unknown · other");
  expect(week.match(/Coverage incomplete/g)).toHaveLength(2);
});

test("missing secondary coverage, stale sources and failures keep available events visible", () => {
  const desk = calendarDesk();
  const secondary = fixtureSource(desk, "a");
  if (secondary.kind !== "calendar") throw new Error("Expected coverage");
  secondary.calendars = ["one"];
  for (const html of surfaces(desk)) {
    expect(html).toContain("Missing from read · Family (a)");
    expect(html).toContain("Walk");
  }
  markStale(desk, "a");
  desk.sources = [{ id: "b", ok: false }];
  for (const html of surfaces(desk)) {
    expect(html).toContain("Out of date · a");
    expect(html).toContain("Unavailable · b");
    expect(html).toContain("Walk");
  }
});

test("a missing end time still leaves an occurrence to open", () => {
  const desk = calendarDesk();
  desk.today = [{ ...fixtureVisit(desk), end: undefined }];
  desk.ahead = [];
  for (const html of surfaces(desk)) {
    expect(html).toContain(visit);
    expect(html).not.toContain("No meetings listed today.");
  }
});

for (const location of ["today", "ahead", "availability"] as const) {
  test(`a provider only present in ${location} has no reported window`, () => {
    const desk = calendarDesk();
    const event = { ...fixtureVisit(desk), source: "third", key: "third:key", title: "Lunch", calendarId: "main", calendar: "Shared" };
    if (location === "availability") {
      desk.calendarAvailability!.events.push({ ...event, availability: { status: "busy", provenance: "fixture" } });
    } else {
      desk[location]!.push(event);
    }
    for (const html of surfaces(desk)) {
      expect(html).toContain("No window reported · third");
      expect(html).not.toContain("Nothing booked");
      expect(html).toContain("Visit");
    }
  });
}

test("ambiguous names preserve enabled entries and ID-specific exclusions", () => {
  const desk = calendarDesk(false);
  desk.calendars!.push({ source: "a", name: "Family", calendarId: "three", enabled: true, color: "#112233" });
  desk.today.push({ ...fixtureVisit(desk), calendarId: undefined, title: "Ambiguous", key: "no-id" });
  for (const html of surfaces(desk)) {
    expect(html).toContain("Ambiguous");
    expect(html).not.toContain("Visit");
  }
});

test("a shorter reporting window counts again when its provider is re-enabled or inventory is absent", () => {
  const desk = calendarDesk();
  desk.calendarAvailability!.sources.reverse();
  desk.calendars!.reverse();
  const source = fixtureSource(desk, "b");
  if (source.kind !== "calendar") throw new Error("Expected calendar");
  source.to = desk.generatedAt;
  const family = fixtureCalendar(desk, "b", "two");
  family.enabled = false;
  const [day, week] = surfaces(desk);
  expect(day).toContain("Off · Family (b)");
  expect(day).not.toContain("Coverage incomplete");
  expect(week.match(/Coverage incomplete/g)).toHaveLength(2);
  family.enabled = true;
  expect(surfaces(desk)[1].match(/Coverage incomplete/g)).toHaveLength(7);
  desk.calendars = undefined;
  expect(surfaces(desk)[0]).toContain("Coverage incomplete");
});

test("a disabled provider cannot contribute missing-window or failure warnings", () => {
  const desk = calendarDesk(true, true);
  for (const row of desk.calendars!) if (row.source === "a") row.enabled = false;
  desk.sources = [{ id: "a", ok: false }];
  for (const html of surfaces(desk)) {
    expect(html).toContain("Off · ");
    expect(html).toContain("Main (a)");
    expect(html).toContain("Family (a)");
    expect(html).not.toContain("Unavailable");
    expect(html).not.toContain("No window reported");
    expect(html).toContain("Walk");
  }
  fixtureCalendar(desk, "a", "two").enabled = true;
  for (const html of surfaces(desk)) {
    expect(html).toContain("Unavailable · a");
    expect(html).toContain("No window reported · a");
    expect(html).toContain("Visit");
  }
});

test("a stale disabled calendar stays off until explicitly enabled", () => {
  const desk = calendarDesk();
  markStale(desk, "b");
  fixtureCalendar(desk, "b", "two").enabled = false;
  for (const html of surfaces(desk)) {
    expect(html).not.toContain("Out of date");
    expect(html).not.toContain("No window reported");
  }
  fixtureCalendar(desk, "b", "two").enabled = true;
  for (const html of surfaces(desk)) {
    expect(html).toContain("Out of date · b");
    expect(html).toContain("Visit");
  }
});

test("missing fixture identities fail explicitly before mutation", () => {
  const desk = calendarDesk();
  expect(() => fixtureCalendar(desk, "b", "one")).toThrow("Missing fixture calendar b/one");
  expect(() => markStale(desk, "absent")).toThrow("Missing fixture source absent");
  desk.today = [];
  expect(() => fixtureVisit(desk)).toThrow("Missing fixture occurrence a:two:visit");
});
