import { expect, test } from "bun:test";
import { act, type ComponentProps } from "react";
import type { DeskEvent } from "@desk/types";
import { createI18n, I18nProvider, type Locale } from "../src/ui/i18n";
import { WallNext } from "../src/ui/wall/next";
import { view } from "./fixtures/desk";
import { fakeClock } from "./fixtures/wall-clock";
import { mountDom } from "./fixtures/dom";

type Desk = ComponentProps<typeof WallNext>["desk"];

const day = new Date(2026, 10, 17, 0, 0).getTime();
const at = (hour: number, minute = 0) => day + (hour * 60 + minute) * 60_000;
const meeting = (title: string, start: number, end: number): DeskEvent => ({ kind: "meeting", key: title, title, at: start, end });
const ready = (today: DeskEvent[], lastSuccess = at(10), ahead?: DeskEvent[]): Desk => ({
  status: "ready", lastSuccess, data: view({ today, ahead }),
});

const i18n = createI18n("en");

function mountComingUp(start: number, locale: Locale = "en") {
  const dom = mountDom();
  const clock = fakeClock(start);
  const messages = locale === "en" ? i18n : createI18n(locale);
  return {
    render: (desk: Desk) => act(async () => dom.root.render(
      <I18nProvider value={messages}><WallNext desk={desk} /></I18nProvider>,
    )),
    setTime: (now: number) => act(async () => {
      clock.sleep(now - Date.now());
      clock.advance(0);
    }),
    rows: () => [...dom.container.querySelectorAll(".wall-next-row")],
    content: () => dom.container.textContent ?? "",
    async cleanup() {
      try {
        await dom.cleanup();
      } finally {
        clock.restore();
      }
    },
  };
}

const { t, time } = i18n;
const span = (start: number, end: number) => t("meeting.span", { from: time(new Date(start)), to: time(new Date(end)) });

test("Coming up shows three Day intervals, preserves overlaps and drops an ended meeting on the clock tick", async () => {
  const wall = mountComingUp(at(10, 15));
  try {
    const first = meeting("Planning", at(10), at(10, 30));
    const overlap = meeting("Design", at(10, 20), at(10, 45));
    const following = meeting("Review", at(11, 15), at(12));
    await wall.render(ready([following, first, overlap]));
    expect(wall.rows().map(row => row.querySelector("strong")?.textContent)).toEqual(["Planning", "Design", "Free time"]);
    expect(wall.rows().map(row => row.querySelector(".wall-next-time")?.textContent)).toEqual([
      span(at(10), at(10, 30)), span(at(10, 20), at(10, 45)), span(at(10, 45), at(11, 15)),
    ]);
    expect(wall.rows()[0]?.querySelector(".wall-next-current")?.textContent).toBe(t("day.now"));

    await wall.setTime(at(10, 30));
    expect(wall.rows().map(row => row.querySelector("strong")?.textContent)).toEqual(["Design", "Free time", "Review"]);
    expect(wall.rows()[0]?.querySelector(".wall-next-current")?.textContent).toBe(t("day.now"));
    await wall.setTime(at(10, 45));
    expect(wall.rows()[0]?.querySelector("strong")?.textContent).toBe("Free time");
    expect(wall.rows()[0]?.querySelector(".wall-next-current")?.textContent).toBe(t("day.now"));
  } finally {
    await wall.cleanup();
  }
});

test("Coming up shows Day's free interval for an all-day-only calendar and distinguishes empty and failed reads", async () => {
  const wall = mountComingUp(at(10));
  try {
    await wall.render(ready([{ kind: "all-day", key: "all-day", title: "Away", at: day }]));
    expect(wall.rows()).toHaveLength(1);
    expect(wall.content()).toContain("Free time");
    expect(wall.content()).toContain(span(at(10), at(18)));
    expect(wall.content()).not.toContain("Away");

    await wall.setTime(at(18));
    expect(wall.content()).toBe(t("wall.next.empty"));
    await wall.render(ready([]));
    expect(wall.content()).toBe(t("wall.next.empty"));
    await wall.render({ status: "unavailable", lastSuccess: at(10), data: null });
    expect(wall.content()).toBe(t("wall.next.unavailable"));
    expect(wall.rows()).toHaveLength(0);
  } finally {
    await wall.cleanup();
  }
});

test("Coming up drops the prior day's calendar at local midnight while Desk refreshes", async () => {
  const wall = mountComingUp(at(23, 59));
  try {
    await wall.render(ready([meeting("Late call", at(23, 50), at(24, 15))], at(23, 59)));
    expect(wall.content()).toContain("Late call");
    await wall.setTime(at(24));
    expect(wall.content()).toBe(t("wall.next.checking"));
    await wall.render(ready([meeting("Early call", at(24, 30), at(25))], at(24)));
    expect(wall.content()).toContain("Early call");
    expect(wall.content()).not.toContain("Late call");
  } finally {
    await wall.cleanup();
  }
});

test("Coming up renders a full meeting title and time range without other event fields", async () => {
  const wall = mountComingUp(at(10));
  try {
    const title = "Planning the coordination handoff for the next set of synthetic review sessions with the working group";
    const event = {
      ...meeting(title, at(10), at(10, 30)),
      note: "Private notes",
      url: "https://example.test/private-room",
      attendees: ["Private attendee"],
      description: "Private description",
    };
    await wall.render(ready([event]));
    const row = wall.rows()[0];
    expect(row?.querySelector("strong")?.textContent).toBe(title);
    expect(row?.querySelector(".wall-next-time")?.textContent).toBe(span(at(10), at(10, 30)));
    expect(row?.outerHTML).not.toMatch(/private|attendee|description/i);
  } finally {
    await wall.cleanup();
  }
});

test("Coming up switches to up to three distinct dated meetings once today's intervals end", async () => {
  const wall = mountComingUp(at(17, 45), "de");
  try {
    const lastToday = meeting("Final call today", at(17, 30), at(18));
    const tomorrow = meeting("Planning", at(34), at(35));
    const sameDay = meeting("Review", at(35), at(36));
    const afterTomorrow = meeting("Design", at(58), at(59));
    await wall.render(ready([lastToday], at(17, 45), [
      meeting("Beyond the limit", at(82), at(83)),
      afterTomorrow,
      { kind: "all-day", key: "away", title: "Away", at: at(24) },
      tomorrow,
      { ...tomorrow },
      { ...lastToday, at: at(30), end: at(31) },
      meeting("Ended", at(15), at(16)),
      { ...meeting("No duration", at(33), at(34)), end: undefined },
      meeting("Invalid duration", at(32), at(31)),
      sameDay,
    ]));
    expect(wall.rows().map(row => row.querySelector("strong")?.textContent)).toEqual(["Final call today"]);

    await wall.setTime(at(18));
    expect(wall.rows().map(row => row.querySelector("strong")?.textContent)).toEqual(["Planning", "Review", "Design"]);
    const { t, time, date } = createI18n("de");
    expect(wall.rows().map(row => row.querySelector(".wall-next-time")?.textContent)).toEqual(
      [[at(34), at(35)], [at(35), at(36)], [at(58), at(59)]].map(([start, end]) => t("wall.next.datedSpan", {
        date: date(new Date(start)),
        span: t("meeting.span", { from: time(new Date(start)), to: time(new Date(end)) }),
      })),
    );
  } finally {
    await wall.cleanup();
  }
});
