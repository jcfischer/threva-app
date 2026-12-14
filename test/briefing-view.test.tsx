import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { BriefingView } from "../src/ui/day/briefing-view";
import { buildQueue } from "../src/ui/queue/order";
import { createI18n, I18nProvider, type Locale } from "../src/ui/i18n";
import type { DeskView } from "@desk/types";
import { act, useState } from "react";
import { createClient } from "@desk/client";
import { QueueView } from "../src/ui/queue/queue-view";
import { EMPTY_SESSION } from "../src/ui/queue/order";
import { item, NOW, view } from "./fixtures/desk";
import { mountDom } from "./fixtures/dom";

test("Day opens the cited card without a write and drops the briefing on refresh failure", async () => {
  const dom = mountDom(["Element", "HTMLElement", "Node"]);
  let requests = 0;
  let refreshes = 0;
  const client = createClient(async () => {
    requests++;
    return new Response("{}");
  });
  const desk = view({
    items: [
      item({ key: "first", kind: "reminder", attention: "action", title: "Later review", urgency: "this-week" }),
      item({ key: "proof", kind: "reminder", attention: "action", title: "Approve proof", why: "Print deadline today" }),
    ],
    sources: [{ id: "mail", ok: false, error: "private diagnostic" }],
    agents: { line: "", working: [{ title: "Prepare handout", note: "", since: NOW }], waiting: 0 },
  });
  function Day({ stale }: { stale: boolean }) {
    const [session, setSession] = useState(EMPTY_SESSION);
    return <QueueView client={client} session={session} setSession={setSession} now={NOW}
      state={{ view: desk, studio: null, error: stale ? { message: null } : null, refresh: () => { refreshes++; } }} />;
  }
  const render = (stale: boolean) => act(async () => { dom.root.render(<Day stale={stale} />); });
  const click = async (selector: string) => {
    const target = dom.container.querySelector<HTMLButtonElement>(selector);
    if (!target) throw new Error(selector);
    await act(async () => { target.click(); });
  };
  try {
    await render(false);
    const panel = dom.container.querySelector(".day-brief");
    expect(panel?.textContent).toContain("Print deadline today");
    expect(panel?.textContent).toContain("Prepare handout");
    expect(panel?.textContent).toContain("mail");
    expect(panel?.textContent).not.toContain("private diagnostic");
    expect(dom.container.querySelector(".card .q")?.textContent).toContain("Later review");
    await click('.day-brief button[aria-label="Open Approve proof in Day"]');
    expect(dom.container.querySelector(".card .q")?.textContent).toContain("Approve proof");
    expect(document.activeElement).toBe(dom.container.querySelector(".whyline"));
    expect(requests).toBe(0);
    await render(true);
    expect(dom.container.querySelector(".day-brief")).toBeNull();
    await click('[role="alert"] button');
    expect(refreshes).toBe(1);
    await render(false);
    expect(dom.container.querySelector(".day-brief")).not.toBeNull();
  } finally {
    await dom.cleanup();
  }
});

function renderBrief(desk: DeskView, locale: Locale = "en") {
  return renderToStaticMarkup(
    <I18nProvider value={createI18n(locale)}>
      <BriefingView view={desk} queue={buildQueue(desk, null, EMPTY_SESSION, NOW)} now={NOW} onPull={() => {}} />
    </I18nProvider>,
  );
}

test("deadlines respect Desk time, preserve dates and distinguish estimates", () => {
  const render = (dueAt: string, dueFrom?: "source" | "classifier") => renderBrief(view({
    timeZone: "America/New_York",
    items: [item({ key: "proof", kind: "reminder", attention: "action", dueAt, dueFrom })],
  }));
  expect(render("2026-11-14T01:30:00Z", "source")).toMatch(/Due Nov 13, 2026(,| at) 8:30\sPM/);
  expect(render("2026-11-14", "classifier")).toContain("Estimated deadline · Nov 14, 2026</p>");
  expect(render("2026-11-14")).toContain("Due Nov 14, 2026</p>");
  for (const invalid of ["bad", "2026-02-30", "2026-02-30T01:30:00Z", "2026-11-14T24:00Z", "2026-11-14T03:00"]) {
    expect(render(invalid)).not.toContain("Due ");
  }
});

test("calendar cautions distinguish stale readings from gaps in both languages", () => {
  const desk = view({ calendarAvailability: { events: [], sources: [
    { id: "work", kind: "unknown", reasonPhrase: { code: "calendar.stale", params: { source: "work" } } },
    { id: "home", kind: "unknown", reasonPhrase: { code: "calendar.no-coverage" } },
  ] } });
  expect(renderBrief(desk)).toContain("Calendar data is out of date for work. Calendar coverage is missing or incomplete for home.");
  expect(renderBrief(desk, "de")).toContain("Die Kalenderdaten für work sind veraltet. Für home fehlen Kalenderdaten oder sie sind unvollständig.");
});

test("the briefing names a different Desk zone only when displaying a time", () => {
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const timeZone = local === "Europe/Zurich" ? "America/New_York" : "Europe/Zurich";
  const desk = view({ timeZone, today: [{ key: "call", kind: "meeting", title: "Call", at: NOW + 60000 }] });
  expect(renderBrief(desk)).toContain(`Times in ${timeZone}`);
  expect(renderBrief(desk, "de")).toContain(`Zeiten in ${timeZone}`);
  expect(renderBrief({ ...desk, timeZone: local })).not.toContain("Times in ");
  const due = (dueAt: string) => renderBrief(view({ timeZone, items: [item({ key: "proof", kind: "reminder", attention: "action", dueAt })] }));
  expect(due("2026-11-14T01:30:00Z")).toContain(`Times in ${timeZone}`);
  expect(due("2026-11-14")).not.toContain("Times in ");
  expect(due("invalidT")).not.toContain("Times in ");
});

test("today’s explicit all-day commitments accompany the next timed event without inventing times", () => {
  const desk = view({
    timeZone: "Europe/Zurich",
    today: [
      { key: "family", kind: "all-day", title: "Family visit", at: NOW - 36000000 },
      { key: "old", kind: "all-day", title: "Yesterday", at: NOW - 86400000, end: NOW - 1000 },
      { key: "call", kind: "meeting", title: "Call", at: NOW + 60000 },
    ],
  });
  expect(renderBrief(desk)).toContain("On your calendar · all day");
  expect(renderBrief(desk, "de")).toContain("Im Kalender · ganztägig");
  expect(renderBrief(desk)).toContain("Family visit");
  expect(renderBrief(desk)).toContain("Call");
  expect(renderBrief(desk)).not.toContain("Yesterday");
});

test("task readers and unclassified capability do not imply missed appointments, even when an optional explainer fails", () => {
  const desk = view({
    today: [{ key: "task", kind: "reminder", title: "Reminder", source: "list", at: NOW }],
    sources: Array.from({ length: 2 }, () => ({ id: "helper", ok: false, error: "private error" })),
    calendarAvailability: { events: [], sources: [
      { id: "list", kind: "attention" },
      { id: "unclassified", kind: "unknown", reasonPhrase: { code: "calendar.capability-unknown", params: { source: "unclassified" } } },
    ] },
  });
  const html = renderBrief(desk);
  expect(html).not.toContain("Calendar coverage");
  expect(html).toContain("<summary>Source status</summary>");
  expect(html.match(/helper/g)).toHaveLength(1);
  expect(html).toContain("Calendar capability unknown · unclassified");
  expect(html).not.toContain("private error");
  expect(renderBrief(desk, "de")).toContain("Quellenstatus");
  desk.calendarAvailability!.sources.push({ id: "helper", kind: "unknown", reasonPhrase: { code: "calendar.stale", params: { source: "helper" } } });
  expect(renderBrief(desk).match(/helper/g)).toHaveLength(1);
  expect(renderBrief(desk)).toContain("Calendar data is out of date for helper.");
});
