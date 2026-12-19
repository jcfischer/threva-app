import { previewFixture } from "./fixtures/week-preview";
import { expect, test } from "bun:test";
import { act } from "react";
import { createMemoryClient } from "@desk/memory-client";
import { App } from "../src/ui/app";
import { WeekView } from "../src/ui/week/view";
import { loadDesk, useDesk, type DeskState } from "../src/ui/queue/use-desk";
import { seededApp } from "./fixtures/desk";
import { mountDom } from "./fixtures/dom";
import { busy, midnight, weekDay, weekDesk, weekTasks } from "./fixtures/week";

test("Week follows Desk refreshes and reaches all six nested rows without a front-card pick", async () => {
  const client = createMemoryClient();
  const dom = mountDom();
  let state: DeskState = { view: null, studio: null, error: null };
  let selected = "";
  const render = async (updated: boolean) => {
    seededApp(client, { desk: weekDesk, myDay: weekDay(updated) });
    state = await loadDesk(client, state);
    await act(async () => dom.root.render(<WeekView state={state} onOpenRow={id => { selected = id; }} />));
  };
  const entries = (date: string) => Array.from(dom.container.querySelectorAll<HTMLButtonElement>(`[data-week-date="${date}"] .week-row`));
  try {
    await render(false);
    expect(entries(busy)).toHaveLength(1);
    expect(entries(midnight)[0].textContent).toBe("Arrivalstarts today");
    await render(true);
    expect(entries(busy)).toHaveLength(6);
    expect(dom.container.querySelectorAll(".week-row")).toHaveLength(7);
    for (const [index, button] of entries(busy).entries()) {
      button.click();
      expect(selected).toBe(weekTasks[index].id);
      expect(button.textContent).toContain("due Fri");
    }
  } finally {
    await dom.cleanup();
  }
});

test("a slow entry read cannot replace more recent Week rows", async () => {
  const client = createMemoryClient();
  seededApp(client, { desk: weekDesk, myDay: weekDay(false) });
  const dom = mountDom();
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof client.myDay>>>();
  try {
    await act(async () => dom.root.render(<App client={client} />));
    const week = Array.from(dom.container.querySelectorAll("button")).find(button => button.textContent === "Week")!;
    client.seed("myDay", () => pending.promise);
    await act(async () => week.click());
    client.seed("myDay", { ok: true, data: weekDay(true) });
    await act(async () => week.click());
    expect(dom.container.querySelectorAll(".week-row")).toHaveLength(7);
    await act(async () => pending.resolve({ ok: true, data: weekDay(false) }));
    expect(dom.container.querySelectorAll(".week-row")).toHaveLength(7);
  } finally {
    await dom.cleanup();
  }
});

test("a failed overlapping poll falls back to the success that landed while it was pending", async () => {
  const client = createMemoryClient();
  seededApp(client, { desk: weekDesk, myDay: weekDay(false) });
  const dom = mountDom();
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof client.desk>>>();
  function Poll() {
    const { refresh, view, pick, studio, error } = useDesk(client);
    return <button onClick={refresh}>{[view?.displayName, pick?.revision, studio?.studio?.personas?.[0], error?.message].join("/")}</button>;
  }
  try {
    await act(async () => dom.root.render(<Poll />));
    const button = dom.container.querySelector("button")!;
    client.seed("desk", { ok: true, data: { ...weekDesk, displayName: "New" } });
    client.seed("studio", { ok: true, data: { studio: { active: [], personas: ["Guide"] } } });
    client.seed("myDay", { ok: true, data: weekDay(true) });
    const failure = { ok: false, status: 503, message: "Unavailable" } as const;
    await act(async () => {
      button.click();
      client.seed("desk", () => pending.promise);
      client.seed("studio", failure);
      client.seed("myDay", failure);
      button.click();
    });
    expect(button.textContent).toBe("New/2/Guide/");
    await act(async () => pending.resolve(failure));
    expect(button.textContent).toBe("New/2/Guide/Unavailable");
  } finally {
    await dom.cleanup();
  }
});

test("Week refreshes only My Day and retains that outline when a slower full poll completes", async () => {
  const client = createMemoryClient();
  seededApp(client, { desk: weekDesk, myDay: weekDay(false) });
  const dom = mountDom();
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof client.desk>>>();
  client.seed("desk", () => pending.promise);
  try {
    await act(async () => dom.root.render(<App client={client} />));
    const week = Array.from(dom.container.querySelectorAll("button")).find(button => button.textContent === "Week")!;
    client.seed("myDay", { ok: true, data: weekDay(true) });
    const from = client.calls.length;
    await act(async () => week.click());
    expect(client.calls.slice(from).map(call => call.name)).toEqual(["myDay"]);
    expect(dom.container.querySelectorAll(".week-row")).toHaveLength(7);
    await act(async () => pending.resolve({ ok: true, data: { ...weekDesk, today: [{ at: weekDesk.generatedAt, key: "event", title: "Arrival", kind: "meeting" }] } }));
    expect(dom.container.querySelectorAll(".week-row")).toHaveLength(7);
    expect(dom.container.querySelectorAll(".week-event")).toHaveLength(1);
  } finally {
    await dom.cleanup();
  }
});

test("a slower Week selection cannot undo a newer full poll", async () => {
  const client = createMemoryClient();
  seededApp(client, { desk: weekDesk, myDay: weekDay(false) });
  const dom = mountDom();
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof client.myDay>>>();
  function Poll() {
    const { refresh, refreshOutline, outline } = useDesk(client);
    return <><button onClick={refreshOutline}>Week</button><button onClick={refresh}>Poll</button><output>{outline?.revision}</output></>;
  }
  try {
    await act(async () => dom.root.render(<Poll />));
    const [week, poll] = dom.container.querySelectorAll("button");
    client.seed("myDay", () => pending.promise);
    await act(async () => week.click());
    client.seed("myDay", { ok: true, data: weekDay(true) });
    await act(async () => poll.click());
    await act(async () => pending.resolve({ ok: true, data: weekDay(false) }));
    expect(dom.container.querySelector("output")?.textContent).toBe("2");
  } finally {
    await dom.cleanup();
  }
});

test("cancelled or outdated reads never reopen a preview or retarget it to a newer outline", async () => {
  const { desk, outline, preview } = previewFixture();
  const client = createMemoryClient();
  const dom = mountDom();
  const show = async (revision: number) => {
    const state = { view: desk, outline: { ...outline, revision }, studio: null, error: null };
    await act(async () => dom.root.render(<WeekView client={client} state={state} onOpenRow={() => {}} refresh={() => {}} />));
  };
  const click = async (label: string) => {
    const button = Array.from(dom.container.querySelectorAll("button")).find(item => item.textContent === label);
    if (!button) throw new Error(label);
    await act(async () => button.click());
  };
  try {
    await show(outline.revision);
    for (const cancel of [true, false]) {
      const pending = Promise.withResolvers<Awaited<ReturnType<typeof client.weekPreview>>>();
      client.seed("weekPreview", () => pending.promise);
      await click("Preview");
      if (cancel) await click("Cancel");
      else await show(outline.revision + 1);
      await act(async () => pending.resolve({ ok: true, data: preview }));
      expect(dom.container.textContent).not.toContain("Draft outline");
      expect(dom.container.textContent?.includes("Week changed")).toBe(!cancel);
      expect(dom.container.querySelectorAll("[data-week-date]")).toHaveLength(7);
    }
    expect(client.calls.map(call => call.name)).toEqual(["weekPreview", "weekPreview"]);
  } finally {
    await dom.cleanup();
  }
});
