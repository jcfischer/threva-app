import { describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { DayView } from "../src/ui/app";
import { createClient } from "@desk/client";
import type { DeskView } from "@desk/types";
import { inboxCard, meetingCard } from "../src/ui/queue/around";
import { buildQueue, EMPTY_SESSION, pin, type Session } from "../src/ui/queue/order";
import { STARTED, afterMeeting, DAY, NOW, item, sweep, view } from "./fixtures/desk";

const MIN = 60_000;
const group = sweep();
const desk = view({
  items: [afterMeeting("ended", "Board call"), item({ key: "soon-card", kind: "meeting", eventKey: "soon", title: "Team standup" }), item({ key: "mail", kind: "mail", title: "Workshop dates" })],
  today: [
    { key: "ended", kind: "meeting", title: "Board call", at: NOW - 60 * MIN, end: NOW - 5 * MIN },
    { key: "soon", kind: "meeting", title: "Team standup", at: NOW + 10 * MIN, end: NOW + 40 * MIN },
    { key: "later", kind: "meeting", title: "Later meeting", at: NOW + 120 * MIN, end: NOW + 150 * MIN },
  ],
  mailSweeps: [group],
  myDay: { ...STARTED, date: DAY, items: [{ task: { id: "task", title: "Write the report" }, areaTitle: "Work" }] },
});

const render = (data: DeskView = desk, session: Session = EMPTY_SESSION, now = NOW) => renderToStaticMarkup(
  <DayView client={createClient(async () => new Response("{}"))} state={{ view: data, studio: null, error: null, refresh: () => {} }} session={session} setSession={() => {}} now={now} />,
);

describe("the day around the card", () => {
  test("keeps the queue before a rail containing the timeline then the footer", () => {
    const html = render();
    expect(html).toContain('<div class="daygrid one"><section class="cards"');
    expect(html.indexOf('class="cards"')).toBeLessThan(html.indexOf('<aside class="rail">'));
    expect(html.indexOf('aria-label="Today"')).toBeLessThan(html.indexOf("Inbox"));
  });

  test("task chips pull their task in a free slot and when still open after the day", () => {
    expect(render()).toContain('<button class="chip" type="button"><span>Write the report</span>');
    const late = render(desk, EMPTY_SESSION, NOW + 12 * 60 * MIN);
    expect(late).toContain("Still open today");
    expect(late).toContain('<button class="chip" type="button"><span>Write the report</span>');
    expect(render(desk, pin(EMPTY_SESSION, "d:task"))).toContain('<span class="q">Write the report</span>');
    expect(render(desk, pin(EMPTY_SESSION, "d:task"))).toContain("Let it move");
  });

  test("only meetings with cards are buttons; dismissed after-meetings lose their button", () => {
    const html = render();
    expect(html).toMatch(/<button type="button" class="slot ev past">[^]*?<b>Board call<\/b>[^]*?<\/button>/);
    expect(html).toMatch(/<button type="button" class="slot ev">[^]*?<b>Team standup<\/b>[^]*?<\/button>/);
    expect(html).toMatch(/<div class="slot ev">[^]*?<b>Later meeting<\/b>[^]*?<\/div>/);
    expect(render({ ...desk, items: desk.items.filter(({ kind }) => kind !== "meeting-after") })).toMatch(/<div class="slot ev past">[^]*?<b>Board call<\/b>[^]*?<\/div>/);
    const queue = buildQueue(desk, null, EMPTY_SESSION, NOW);
    expect(meetingCard(queue, "later")).toBeUndefined();
    for (const [eventKey, expected] of [["soon", "i:soon-card"], ["ended", "i:after-ended"]]) {
      const target = meetingCard(queue, eventKey);
      expect(target?.k).toBe(expected);
      expect(buildQueue(desk, null, pin(EMPTY_SESSION, target!.k), NOW)[0]?.k).toBe(expected);
    }
  });

  test("Inbox prefers the first sweep, then mail, including digests; a clear inbox is plain text", () => {
    expect(render()).toContain('<button type="button" class="slot" style="grid-template-columns:minmax(0,1fr)"><span><b>Inbox</b>');
    const queue = buildQueue(desk, null, pin(EMPTY_SESSION, "i:mail"), NOW);
    expect(inboxCard(queue)?.k).toBe("s:news");
    expect(buildQueue(desk, null, pin(EMPTY_SESSION, inboxCard(queue)!.k), NOW)[0]?.k).toBe("s:news");
    const mailOnly = view({ items: desk.items });
    expect(inboxCard(buildQueue(mailOnly, null, EMPTY_SESSION, NOW))?.k).toBe("i:mail");
    const digestOnly = view({ mailDigests: [group] });
    expect(inboxCard(buildQueue(digestOnly, null, EMPTY_SESSION, NOW))?.k).toBe("s:news");
    expect(inboxCard([])).toBeUndefined();
    expect(render(view())).toContain('<div class="slot" style="grid-template-columns:minmax(0,1fr)"><span><b>Inbox</b>');
  });
});

describe("Day inbox health", () => {
  const failed = (id: string) => ({ id, ok: false, error: "private-stderr: subject" });
  const healthy = (id: string) => ({ id, ok: true });
  const current = item({ key: "mail:fresh", kind: "mail", source: "mail-home", title: "Current letter", freshness: "fresh" });

  const round = (mail: string[], calendar: string[] = []) => ({
    id: null, revision: 0, due: false, waiting: 0, groups: [], mails: [],
    nextScheduledAt: "2026-11-13T12:30:00Z", unavailable: { mail, calendar },
  });

  test("calendar-only failures never imply an inbox outage, regardless of the source name", () => {
    for (const id of ["mail", "office-mail", "mail-home"]) {
      const html = render(view({ sources: [failed(id)], mailRound: round([], [id]) }));
      expect(html).toContain("The inbox is clear.");
      expect(html).not.toContain("Check your inbox directly");
      expect(html).not.toContain("Could not refresh");
    }
  });

  test("a calendar-only failure leaves fresh mail from the same source available", () => {
    const mailRound = {
      ...round([], [current.source]), id: "open", due: true,
      mails: [{ key: current.key, subject: current.title, from: "Example" }],
    };
    const data = { sources: [failed(current.source)], mailRound };
    const html = render(view({ ...data, items: [current] }));
    expect(html).toContain("Current letter");
    expect(html).toContain("1 open mail · 0 groups to let go");
    expect(html).not.toContain("Incomplete");
    expect(html).not.toContain("Check your inbox directly");
    expect(render(view({ ...data, items: [{ ...current, freshness: "stale" }] }))).toContain("Showing saved mail");
    expect(render(view({ ...data, items: [{ ...current, freshness: "unavailable" }] }))).toContain("Incomplete");
    expect(render(view({ sources: data.sources, items: [current] }))).toContain("Incomplete");
  });

  test("without a round or mail cards, an unidentified outage leaves status unknown", () => {
    const day = new Window().document.createElement("div");
    for (const id of ["reader", "mail-home", "office-mail"]) {
      const html = render(view({ sources: [failed(id)] }));
      day.innerHTML = html;
      const status = [...day.querySelectorAll(".day-brief details")].find(details =>
        details.querySelector("summary")?.textContent.trim() === "Source status");
      expect(status?.textContent).toContain(`Couldn’t refresh ${id}.`);
      expect(html).not.toContain("Some sources could not be refreshed.");
      expect(html).toContain("Status unknown");
      expect(html).not.toContain("The inbox is clear.");
      expect(html).not.toContain("Nothing needs you right now.");
      expect(html).not.toContain("Check your inbox directly");
      expect(html).not.toContain("private-stderr");
    }
  });

  test("an unavailable inbox never looks clear and recovery restores a true empty state", () => {
    const html = render(view({ sources: [failed("mail-home"), failed("office-mail")], mailRound: round(["mail-home", "office-mail"]) }));
    expect(html).not.toContain("The inbox is clear.");
    expect(html).not.toContain("Nothing needs you right now.");
    expect(html).toContain("Could not refresh mail-home");
    expect(html).toContain("Could not refresh office-mail");
    expect(html).toContain("Check your inbox directly");
    expect(html).not.toContain("private-stderr");
    const recovered = render(view({ sources: [healthy("mail-home"), healthy("office-mail"), failed("ruling-explainer")], mailRound: round([]) }));
    expect(recovered).toContain("The inbox is clear.");
    expect(recovered).not.toContain("Could not refresh");
  });

  test("a healthy card remains available while cached mail is labelled beside the queue and inbox", () => {
    const cached = item({ key: "mail:cached", kind: "mail", source: "second", title: "Private letter", freshness: "stale" });
    const html = render(view({ sources: [healthy("mail-home"), failed("second")], items: [current, cached] }));
    expect(html).toContain("Current letter");
    expect(html).toContain("Could not refresh second");
    expect(html).toContain("Showing saved mail");
    expect(html).toContain("Incomplete · 2 open mails · 0 groups to let go");
    expect(html).not.toContain("private-stderr");
    expect(/role="status"[^>]*>(.*?)<\/p>/.exec(html)?.[1]).not.toContain("Private letter");
  });

  test("freshness alone can mark saved mail, with no stale warning on a fresh read", () => {
    const html = render(view({ items: [{ ...current, freshness: "stale" }] }));
    expect(html).toContain("Showing saved mail");
    expect(render(view({ items: [current] }))).not.toContain("Showing saved mail");
  });
});
