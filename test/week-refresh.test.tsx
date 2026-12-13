import { expect, test } from "bun:test";
import { act } from "react";
import { createMemoryClient } from "@desk/memory-client";
import { App } from "../src/ui/app";
import { WeekView } from "../src/ui/week/view";
import { loadDesk, type DeskState } from "../src/ui/queue/use-desk";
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
