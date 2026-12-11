import { expect, spyOn, test } from "bun:test";
import { act } from "react";
import type { Window as HappyWindow } from "happy-dom";
import { createMemoryClient, type ReplyOf } from "@desk/memory-client";
import { App } from "../src/ui/app";
import { localDate } from "../src/ui/day/earlier";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { useWallData } from "../src/ui/wall/use-wall-data";
import { item, served, studio, thread, view } from "./fixtures/desk";
import { mountDom } from "./fixtures/dom";

function fakeClock(start: number) {
  let now = start;
  let nextId = 0;
  const timers = new Map<number, { task: () => void; at: number; interval?: number }>();
  function schedule(task: () => void, delay: number, interval?: number) {
    const id = ++nextId;
    timers.set(id, { task, at: now + delay, interval });
    return id;
  }
  function clear(id: number) { timers.delete(id); }
  const spies = [
    spyOn(Date, "now").mockImplementation(() => now),
    spyOn(globalThis, "setTimeout").mockImplementation(((task: () => void, delay: number) => schedule(task, delay)) as typeof setTimeout),
    spyOn(globalThis, "setInterval").mockImplementation(((task: () => void, delay: number) => schedule(task, delay, delay)) as typeof setInterval),
    spyOn(globalThis, "clearTimeout").mockImplementation(clear as typeof clearTimeout),
    spyOn(globalThis, "clearInterval").mockImplementation(clear as typeof clearInterval),
  ];
  return {
    advance(ms: number) {
      const end = now + ms;
      while (true) {
        const job = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
        if (!job || job[1].at > end) break;
        const [id, timer] = job;
        now = Math.max(now, timer.at);
        if (timer.interval === undefined) timers.delete(id);
        else timer.at += timer.interval;
        timer.task();
      }
      now = end;
    },
    sleep(ms: number) { now += ms; },
    get pending() { return timers.size; },
    restore() { for (const spy of spies) spy.mockRestore(); },
  };
}

const FAILURE = { ok: false, message: null, status: 503 } as const;
const ready = <T,>(data: T) => ({ ok: true, data }) as const;
const outline = (date: string, title = "Outline") => served({
  date, revision: 1, outline: { id: "root", title, ordering: "parallel", weight: 1, children: [] },
});

const midday = new Date(2026, 10, 17, 12).getTime();
const desk = (title: string) => ready(view({ items: [item({ key: title, kind: "sensor", title })] }));

function mountWall(start = midday) {
  const dom = mountDom();
  const clock = fakeClock(start);
  const client = createMemoryClient();
  let data: ReturnType<typeof useWallData> | undefined;
  function Probe() { data = useWallData(client); return null; }

  client.seed("desk", ready(view()));
  client.seed("studio", ready(studio()));
  client.seed("myDay", ready(outline(localDate(start))));

  const calls = () => client.calls.map(call => call.name);
  const unmount = () => act(async () => dom.root.render(null));
  return {
    client,
    clock,
    calls,
    read: () => data!,
    mount: () => act(async () => dom.root.render(<Probe />)),
    unmount,
    advance: (ms: number) => act(async () => clock.advance(ms)),
    wake: (event: string) => act(async () => window.dispatchEvent(new window.Event(event))),
    setHidden: (hidden: boolean) => act(async () => {
      Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
      document.dispatchEvent(new window.Event("visibilitychange"));
    }),
    async cleanup() {
      await unmount();
      clock.restore();
      await dom.cleanup();
    },
  };
}

test("the Wall reads each source independently and replaces failed data with recovered or empty data", async () => {
  const wall = mountWall();
  const { client, read, advance } = wall;
  client.seed("desk", FAILURE);
  client.seed("studio", ready(studio(thread("initial", true))));
  try {
    await wall.mount();
    expect(wall.calls()).toEqual(["desk", "studio", "myDay"]);
    expect(read().desk).toEqual({ status: "unavailable", data: null, lastSuccess: null });
    expect(read().studio.lastSuccess).toBe(midday);
    expect(read().myDay.status).toBe("ready");

    client.seed("desk", desk("First Desk"));
    await advance(15_000);
    expect(read().desk.data?.items[0]?.title).toBe("First Desk");
    expect(read().desk.lastSuccess).toBe(midday + 15_000);

    client.seed("studio", FAILURE);
    client.seed("myDay", ready(outline(localDate(midday), "Refreshed plan")));
    await advance(15_000);
    expect(read().studio).toEqual({ status: "unavailable", data: null, lastSuccess: midday + 15_000 });
    expect(read().myDay.data?.outline.title).toBe("Refreshed plan");
    expect(read().desk.status).toBe("ready");

    client.seed("studio", ready(studio()));
    client.seed("desk", ready(view()));
    await advance(15_000);
    expect(read().studio.data?.studio?.active).toEqual([]);
    expect(read().desk.data?.items).toEqual([]);
  } finally {
    await wall.cleanup();
  }
});

test("the Wall times out a pending read and ignores its late response after recovery", async () => {
  const wall = mountWall();
  const { client, read, advance } = wall;
  const delayed = Promise.withResolvers<ReplyOf<"desk">>();
  let signal: AbortSignal | undefined;
  client.seed("desk", desk("First Desk"));
  try {
    await wall.mount();
    client.seed("desk", requestSignal => { signal = requestSignal; return delayed.promise; });
    await advance(15_000);
    expect(read().desk.status).toBe("ready");
    await advance(1000);
    await wall.wake("focus");
    expect(wall.calls().filter(name => name === "desk")).toHaveLength(2);
    await advance(9000);
    expect(signal?.aborted).toBe(true);
    expect(read().desk).toEqual({ status: "unavailable", data: null, lastSuccess: midday });

    client.seed("desk", desk("New Desk"));
    await advance(5000);
    expect(read().desk.data?.items[0]?.title).toBe("New Desk");
    await act(async () => delayed.resolve(desk("Late Desk")));
    expect(read().desk.data?.items[0]?.title).toBe("New Desk");
  } finally {
    await wall.cleanup();
  }
});

test("the Wall aborts pending reads and stops refreshing on unmount", async () => {
  const wall = mountWall();
  const pending = Promise.withResolvers<ReplyOf<"studio">>();
  let signal: AbortSignal | undefined;
  wall.client.seed("studio", requestSignal => { signal = requestSignal; return pending.promise; });
  try {
    await wall.mount();
    await wall.unmount();
    expect(signal?.aborted).toBe(true);
    expect(wall.clock.pending).toBe(0);

    const callsBeforeUnmount = wall.calls();
    await wall.advance(60_000);
    await wall.wake("online");
    expect(wall.calls()).toEqual(callsBeforeUnmount);
  } finally {
    await wall.cleanup();
  }
});

test("Wall focus refreshes healthy sources without delaying a pending Desk retry", async () => {
  const wall = mountWall();
  const pending = Promise.withResolvers<ReplyOf<"desk">>();
  wall.client.seed("desk", () => pending.promise);
  try {
    await wall.mount();
    await wall.advance(9000);
    await wall.wake("focus");
    expect(wall.calls()).toEqual(["desk", "studio", "myDay", "studio", "myDay"]);

    wall.client.seed("desk", desk("Recovered Desk"));
    await wall.advance(5000);
    expect(wall.read().desk.status).toBe("unavailable");
    expect(wall.calls().filter(name => name === "desk")).toHaveLength(1);
    await wall.advance(1000);
    expect(wall.calls()).toEqual(["desk", "studio", "myDay", "studio", "myDay", "desk"]);
    expect(wall.read().desk.data?.items[0]?.title).toBe("Recovered Desk");
  } finally {
    await wall.cleanup();
  }
});

test("the Wall skips polling while hidden and refreshes when visible", async () => {
  const wall = mountWall();
  wall.client.seed("desk", desk("First Desk"));
  try {
    await wall.mount();
    await wall.setHidden(true);
    wall.client.seed("desk", desk("Visible Desk"));
    await wall.advance(30_000);
    expect(wall.calls()).toEqual(["desk", "studio", "myDay"]);
    expect(wall.read().desk.data?.items[0]?.title).toBe("First Desk");

    await wall.setHidden(false);
    expect(wall.calls()).toEqual(["desk", "studio", "myDay", "desk", "studio", "myDay"]);
    expect(wall.read().desk.data?.items[0]?.title).toBe("Visible Desk");
  } finally {
    await wall.cleanup();
  }
});

test("Desk rejects a previous-day response even before the rollover tick", async () => {
  const wall = mountWall(new Date(2026, 10, 17, 23, 59, 59, 800).getTime());
  const yesterday = Promise.withResolvers<ReplyOf<"desk">>();
  wall.client.seed("desk", () => yesterday.promise);
  try {
    await wall.mount();
    wall.clock.sleep(300);
    await act(async () => yesterday.resolve(desk("Yesterday")));
    expect(wall.read().desk.status).toBe("unavailable");
    expect(wall.read().desk.lastSuccess).toBeNull();
  } finally {
    await wall.cleanup();
  }
});

test("an unfinished Desk read from yesterday cannot replace today’s calendar", async () => {
  const wall = mountWall(new Date(2026, 10, 17, 23, 59, 57).getTime());
  const yesterday = Promise.withResolvers<ReplyOf<"desk">>();
  wall.client.seed("desk", () => yesterday.promise);
  try {
    await wall.mount();
    wall.client.seed("desk", desk("Today"));
    await wall.advance(3000);
    expect(wall.read().desk.data?.items[0]?.title).toBe("Today");
    await act(async () => yesterday.resolve(desk("Yesterday")));
    expect(wall.read().desk.data?.items[0]?.title).toBe("Today");
  } finally {
    await wall.cleanup();
  }
});

test("Wall refreshes after wake and midnight, and rejects yesterday's My Day response", async () => {
  const start = new Date(2026, 10, 17, 23, 59, 50).getTime();
  const wall = mountWall(start);
  const { client, read } = wall;
  const yesterday = {
    ...outline(localDate(start), "Yesterday"),
    work: { confirmedIds: ["yesterday"], selection: { kind: "manual" as const, id: "yesterday" } },
  };
  const today = outline(localDate(start + 10_000), "Today");
  const late = Promise.withResolvers<ReplyOf<"myDay">>();
  client.seed("myDay", ready(yesterday));
  try {
    await wall.mount();
    expect(read().myDay.data?.work.selection).toEqual({ kind: "manual", id: "yesterday" });
    client.seed("myDay", () => late.promise);
    wall.clock.sleep(2000);
    await wall.wake("pageshow");
    expect(wall.calls().filter(name => name === "myDay")).toHaveLength(2);

    client.seed("myDay", ready(yesterday));
    await wall.advance(8000);
    expect(read().myDay).toEqual({ status: "unavailable", data: null, lastSuccess: start });
    expect(wall.calls().filter(name => name === "myDay")).toHaveLength(3);

    client.seed("myDay", ready(today));
    wall.clock.sleep(5000);
    await wall.setHidden(false);
    expect(read().myDay.data?.outline.title).toBe("Today");
    await act(async () => late.resolve(ready(yesterday)));
    expect(read().myDay.data?.outline.title).toBe("Today");
  } finally {
    await wall.cleanup();
  }
});

test("Wall renders localized status for pending, ready and unavailable sources", async () => {
  const dom = mountDom();
  const browser = window as unknown as HappyWindow;
  browser.happyDOM.setURL("http://localhost/?view=wall");
  const clock = fakeClock(midday);
  const client = createMemoryClient();
  const held = Promise.withResolvers<ReplyOf<"studio">>();
  client.seed("desk", FAILURE);
  client.seed("studio", () => held.promise);
  client.seed("myDay", ready(outline(localDate(Date.now()))));
  const status = (source: string) => dom.container.querySelector(`[data-wall-source="${source}"]`);
  try {
    await act(async () => dom.root.render(<I18nProvider value={createI18n("de")}><App client={client} /></I18nProvider>));
    expect(status("desk")?.textContent).toBe("Schreibtisch nicht verfügbar");
    expect(status("studio")?.textContent).toBe("Studio wird geladen…");
    expect(status("myDay")?.getAttribute("data-state")).toBe("ready");
    expect(status("myDay")?.textContent).toBe("Mein Tag · Aktualisiert um 12:00");
    expect(client.calls.map(call => call.name)).toEqual(["contract", "desk", "studio", "myDay"]);
    await act(async () => clock.advance(10_000));
    expect(status("studio")?.textContent).toBe("Studio nicht verfügbar");
  } finally {
    await act(async () => dom.root.render(null));
    clock.restore();
    await dom.cleanup();
  }
});
