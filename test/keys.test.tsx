import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DayView } from "../src/ui/app";
import { createClient } from "@desk/client";
import type { DeskView } from "@desk/types";
import { I18nProvider, createI18n } from "../src/ui/i18n";
import { keyMap } from "../src/ui/queue/keys";
import { buildQueue, EMPTY_SESSION, pin } from "../src/ui/queue/order";
import { STARTED, afterMeeting, DAY, NOW, item, studio, sweep, thread, view } from "./fixtures/desk";

const group = sweep({ mails: [{ key: "m1", from: "News", subject: "Issue" }] });
const task = { task: { id: "todo", title: "Write the report" }, areaTitle: "Work" };
const ended = { key: "ended", kind: "meeting" as const, title: "Board call", at: NOW - 60 * 60_000, end: NOW - 5 * 60_000 };
const desk = view({
  items: [afterMeeting("ended", "Board call"), item({ key: "soon", kind: "meeting" }), item({ key: "agent", kind: "decision" }), item({ key: "mail", kind: "mail" }), item({ key: "item", kind: "sensor" })],
  today: [ended], mailSweeps: [group], myDay: { ...STARTED, date: DAY, items: [task] },
});

const render = (data: DeskView, key?: string, locale: "en" | "de" = "en") => renderToStaticMarkup(
  <I18nProvider value={createI18n(locale)}>
    <DayView client={createClient(async () => new Response("{}"))} state={{ view: data, studio: null, error: null, refresh: () => {} }} session={key ? pin(EMPTY_SESSION, key) : EMPTY_SESSION} setSession={() => {}} now={NOW} />
  </I18nProvider>,
);

describe("front card key map", () => {
  const queue = buildQueue(desk, studio(thread("waiting", true)), EMPTY_SESSION, NOW);

  test("Enter completes a task and lets a sweep go with the same Desk requests as their buttons", () => {
    expect(keyMap(queue.find((e) => e.type === "task"))?.enter).toEqual({ label: "card.task.done", myDay: { op: "done", id: "todo" } });
    expect(keyMap(queue.find((e) => e.type === "sweep"))?.enter).toEqual({ label: "card.sweep.archive", mail: { action: "sweep", sweep: "news", keys: ["m1"], target: "archive" } });
  });

  test("all other cards have no Enter act; Esc skips except for after-meeting dismissal", () => {
    expect(queue.map((e) => e.type).sort()).toEqual(["after", "agent", "close", "item", "mail", "soon", "sweep", "task", "thread"]);
    for (const entry of queue) {
      const keys = keyMap(entry);
      if (entry.type !== "task" && entry.type !== "sweep") expect(keys?.enter).toBeNull();
      expect(keys?.esc).toEqual(entry.type === "after" ? { kind: "dismiss", label: "meeting.after.nothing" } : { kind: "skip", label: "queue.skip" });
    }
    expect(keyMap(undefined)).toBeNull();
  });
});

describe("day keys", () => {
  const items = [task, { task: { id: "two", title: "Call the bank" }, areaTitle: "Home" }];

  test("Enter on the proposal starts the day with the served ids in served order", () => {
    const [proposal] = buildQueue(view({ myDay: { ...STARTED, phase: "proposed", date: DAY, items } }), null, EMPTY_SESSION, NOW);
    expect(keyMap(proposal)?.enter).toEqual({ label: "card.day.start", myDay: { op: "start", ids: ["todo", "two"] } });
  });

  test("a Studio-owned task has no Enter act", () => {
    const [studioTask] = buildQueue(view({ myDay: { ...STARTED, studioTasks: [{ id: "todo", slug: "budget" }], date: DAY, items } }), null, EMPTY_SESSION, NOW);
    expect(studioTask?.k).toBe("d:todo");
    expect(keyMap(studioTask)?.enter).toBeNull();
  });
});

describe("key hints under the front card", () => {
  test("names task, sweep and after-meeting acts from the catalog", () => {
    const taskHtml = render(desk, "d:todo");
    expect(taskHtml).toContain('<div class="keyhint"><span><kbd>Enter</kbd> Done</span></div>');
    expect(taskHtml.indexOf('class="keyhint"')).toBeGreaterThan(taskHtml.indexOf("Write the report"));
    expect(render(desk, "s:news")).toContain("<kbd>Enter</kbd> Archive all");
    expect(render(desk, "i:after-ended")).toContain('<div class="keyhint"><span><kbd>Esc</kbd> Nothing to note</span></div>');
    expect(render(desk, "d:todo", "de")).toContain("<kbd>Enter</kbd> Erledigt");
  });

  test("mail has only Esc, and an empty queue has no hint", () => {
    expect(render(desk, "i:mail")).not.toContain('class="keyhint"');
    expect(render(desk, "i:mail")).toContain('<kbd aria-hidden="true">Esc</kbd> Not now</button>');
    expect(render(view())).not.toContain('class="keyhint"');
  });
});
