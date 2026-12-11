import { expect, spyOn, test } from "bun:test";
import { act, type ComponentProps } from "react";
import type { DeskEvent } from "@desk/types";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { WallNext } from "../src/ui/wall/next";
import { view } from "./fixtures/desk";
import { mountDom } from "./fixtures/dom";

type Desk = ComponentProps<typeof WallNext>["desk"];

const day = new Date(2026, 10, 17, 0, 0).getTime();
const at = (hour: number, minute = 0) => day + (hour * 60 + minute) * 60_000;
const meeting = (title: string, start: number, end: number): DeskEvent => ({ kind: "meeting", key: title, title, at: start, end });
const ready = (today: DeskEvent[], lastSuccess = at(10)): Desk => ({
  status: "ready", lastSuccess, data: view({ today }),
});

const i18n = createI18n("en");

function mountComingUp(start: number) {
  const dom = mountDom();
  const clock = spyOn(Date, "now").mockReturnValue(start);
  const callbacks = new Map<ReturnType<typeof setTimeout>, () => void>();
  const timeout = globalThis.setTimeout;
  const clear = globalThis.clearTimeout;
  const timers = spyOn(globalThis, "setTimeout").mockImplementation(((tick: () => void, ms: number) => {
    const id = timeout(tick, ms);
    callbacks.set(id, tick);
    return id;
  }) as typeof setTimeout);
  const cancelled = spyOn(globalThis, "clearTimeout").mockImplementation(id => {
    if (id) callbacks.delete(id as ReturnType<typeof setTimeout>);
    clear(id as ReturnType<typeof setTimeout>);
  });
  return {
    render: (desk: Desk) => act(async () => dom.root.render(
      <I18nProvider value={i18n}><WallNext desk={desk} /></I18nProvider>,
    )),
    setTime: (now: number) => act(async () => {
      clock.mockReturnValue(now);
      for (const [id, tick] of [...callbacks]) {
        clearTimeout(id);
        tick();
      }
    }),
    rows: () => [...dom.container.querySelectorAll(".wall-next-row")],
    content: () => dom.container.textContent ?? "",
    async cleanup() {
      try {
        await dom.cleanup();
      } finally {
        clock.mockRestore();
        timers.mockRestore();
        cancelled.mockRestore();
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
