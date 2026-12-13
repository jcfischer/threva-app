import { expect, test } from "bun:test";
import { act } from "react";
import { createMemoryClient } from "@desk/memory-client";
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
    await act(async () => dom.root.render(<WeekView client={client} state={state} onOpenRow={id => { selected = id; }} />));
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
