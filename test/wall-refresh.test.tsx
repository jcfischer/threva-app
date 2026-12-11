import { expect, spyOn, test } from "bun:test";
import { act } from "react";
import type { Window as HappyWindow } from "happy-dom";
import { createClient, type DeskClient, type Fetch } from "@desk/client";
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
        now = timer.at;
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

test("the Wall reads each source independently, clears failed and empty data, and ignores responses after timeout and unmount", async () => {
  const dom = mountDom();
  const start = new Date(2026, 10, 17, 12).getTime();
  const clock = fakeClock(start);
  const client = createMemoryClient();
  const delayed = Promise.withResolvers<ReplyOf<"desk">>();
  const pendingStudio = Promise.withResolvers<ReplyOf<"studio">>();
  let deskSignal: AbortSignal | undefined;
  let studioSignal: AbortSignal | undefined;
  let data: ReturnType<typeof useWallData> | undefined;
  function Probe() { data = useWallData(client); return null; }
  const desk = (title: string) => ready(view({ items: [item({ key: title, kind: "sensor", title })] }));
  const read = () => data!;
  const advance = (ms: number) => act(async () => clock.advance(ms));

  client.seed("desk", FAILURE);
  client.seed("studio", ready(studio(thread("initial", true))));
  client.seed("myDay", ready(outline(localDate(start))));
  try {
    await act(async () => dom.root.render(<Probe />));
    expect(client.calls.map(call => call.name)).toEqual(["desk", "studio", "myDay"]);
    expect(read().desk).toEqual({ status: "unavailable", data: null, lastSuccess: null });
    expect(read().studio.lastSuccess).toBe(start);
    expect(read().myDay.status).toBe("ready");

    client.seed("desk", desk("First Desk"));
    await advance(15_000);
    expect(read().desk.data?.items[0]?.title).toBe("First Desk");
    expect(read().desk.lastSuccess).toBe(start + 15_000);

    client.seed("desk", signal => { deskSignal = signal; return delayed.promise; });
    client.seed("studio", FAILURE);
    client.seed("myDay", ready(outline(localDate(start), "Refreshed plan")));
    await advance(15_000);
    expect(read().studio).toEqual({ status: "unavailable", data: null, lastSuccess: start + 15_000 });
    expect(read().myDay.data?.outline.title).toBe("Refreshed plan");
    expect(read().desk.status).toBe("ready");
    await advance(1000);
    await act(async () => window.dispatchEvent(new window.Event("focus")));
    expect(client.calls.filter(call => call.name === "desk")).toHaveLength(3);
    await advance(9000);
    expect(deskSignal?.aborted).toBe(true);
    expect(read().desk).toEqual({ status: "unavailable", data: null, lastSuccess: start + 15_000 });

    client.seed("desk", desk("New Desk"));
    client.seed("studio", ready(studio()));
    await advance(6000);
    expect(read().desk.data?.items[0]?.title).toBe("New Desk");
    expect(read().studio.data?.studio?.active).toEqual([]);
    await act(async () => delayed.resolve(desk("Late Desk")));
    expect(read().desk.data?.items[0]?.title).toBe("New Desk");

    client.seed("desk", ready(view()));
    client.seed("studio", signal => { studioSignal = signal; return pendingStudio.promise; });
    await advance(15_000);
    expect(read().desk.data?.items).toEqual([]);
    await act(async () => dom.root.render(null));
    expect(studioSignal?.aborted).toBe(true);
    expect(clock.pending).toBe(0);
    const callsBeforeUnmount = client.calls.length;
    await advance(60_000);
    await act(async () => window.dispatchEvent(new window.Event("online")));
    expect(client.calls).toHaveLength(callsBeforeUnmount);
  } finally {
    await act(async () => dom.root.render(null));
    clock.restore();
    await dom.cleanup();
  }
});

test("Wall refreshes after wake and midnight, and rejects yesterday's My Day response", async () => {
  const dom = mountDom();
  const start = new Date(2026, 10, 17, 23, 59, 50).getTime();
  const clock = fakeClock(start);
  const client = createMemoryClient();
  const yesterday = {
    ...outline(localDate(start), "Yesterday"),
    work: { confirmedIds: ["yesterday"], selection: { kind: "manual" as const, id: "yesterday" } },
  };
  const today = outline(localDate(start + 10_000), "Today");
  const late = Promise.withResolvers<ReplyOf<"myDay">>();
  let data: ReturnType<typeof useWallData> | undefined;
  function Probe() { data = useWallData(client); return null; }
  const read = () => data!;
  client.seed("desk", ready(view()));
  client.seed("studio", ready(studio()));
  client.seed("myDay", ready(yesterday));
  try {
    await act(async () => dom.root.render(<Probe />));
    expect(read().myDay.data?.work.selection).toEqual({ kind: "manual", id: "yesterday" });
    client.seed("myDay", () => late.promise);
    clock.sleep(2000);
    await act(async () => window.dispatchEvent(new window.Event("pageshow")));
    expect(client.calls.filter(call => call.name === "myDay")).toHaveLength(2);

    client.seed("myDay", ready(yesterday));
    await act(async () => clock.advance(8000));
    expect(read().myDay).toEqual({ status: "unavailable", data: null, lastSuccess: start });
    expect(client.calls.filter(call => call.name === "myDay")).toHaveLength(3);

    client.seed("myDay", ready(today));
    clock.sleep(5000);
    await act(async () => document.dispatchEvent(new window.Event("visibilitychange")));
    expect(read().myDay.data?.outline.title).toBe("Today");
    await act(async () => late.resolve(ready(yesterday)));
    expect(read().myDay.data?.outline.title).toBe("Today");
  } finally {
    await act(async () => dom.root.render(null));
    clock.restore();
    await dom.cleanup();
  }
});

test("Wall renders localized source status and passes cancellation signals through the HTTP client", async () => {
  const dom = mountDom();
  const browser = window as unknown as HappyWindow;
  browser.happyDOM.setURL("http://localhost/?view=wall");
  const clock = fakeClock(new Date(2026, 10, 17, 12).getTime());
  const held = Promise.withResolvers<Response>();
  const calls: { path: string; init?: RequestInit }[] = [];
  const fetch: Fetch = async (path, init) => {
    calls.push({ path, init });
    switch (path) {
      case "/api/desk/contract": return Response.json({ version: "2.0.0" });
      case "/api/desk": return new Response(null, { status: 503 });
      case "/api/desk/studio": return held.promise;
      case "/api/desk/my-day": return Response.json(outline(localDate(Date.now())));
      default: throw new Error(path);
    }
  };
  const client: DeskClient = createClient(fetch);
  const status = (source: string) => dom.container.querySelector(`[data-wall-source="${source}"]`);
  try {
    await act(async () => dom.root.render(<I18nProvider value={createI18n("de")}><App client={client} /></I18nProvider>));
    expect(status("desk")?.textContent).toBe("Schreibtisch nicht verfügbar");
    expect(status("studio")?.textContent).toBe("Studio wird geladen…");
    expect(status("myDay")?.getAttribute("data-state")).toBe("ready");
    expect(calls.map(call => call.path)).toEqual(["/api/desk/contract", "/api/desk", "/api/desk/studio", "/api/desk/my-day"]);
    expect(calls.every(call => call.init?.method === undefined)).toBe(true);
    expect(calls.slice(1).every(call => call.init?.signal instanceof AbortSignal)).toBe(true);
    await act(async () => clock.advance(10_000));
    expect(calls.find(call => call.path === "/api/desk/studio")?.init?.signal?.aborted).toBe(true);
    expect(status("studio")?.textContent).toBe("Studio nicht verfügbar");
  } finally {
    await act(async () => dom.root.render(null));
    clock.restore();
    await dom.cleanup();
  }
});
