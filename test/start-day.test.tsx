import { expect, test } from "bun:test";
import { act } from "react";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import type { DeskDay, DeskView, MyDayCommand, TodayTask } from "@desk/types";
import { App } from "../src/ui/app";
import { DAY, seededApp, STARTED, view } from "./fixtures/desk";
import { mountDom } from "./fixtures/dom";

const task = (id: string, title: string, areaTitle: string): TodayTask => ({ task: { id, title }, areaTitle });
const ITEMS = [task("t1", "Write the report", "Work"), task("t2", "Call the bank", "Home"), task("t3", "Plan the offsite", "Work")];
const OUTLINE = { date: DAY, revision: 1, outline: { id: "root", title: "Everything", ordering: "parallel" as const, weight: 1, children: [] } };

const dayView = (day: Partial<DeskDay>): DeskView => view({ myDay: { ...STARTED, date: DAY, items: ITEMS, ...day } });

function stack(first: DeskView, answer?: (command: MyDayCommand) => DeskView | { ok: false; message: string | null; status: number }) {
  const client = createMemoryClient();
  let current = first;
  seededApp(client, { desk: () => current });
  client.seed("myDay.change", (_date, command) => {
    const next = answer?.(command);
    if (next && "ok" in next) return next;
    if (next) current = next;
    return { ok: true, data: { view: OUTLINE } };
  });
  return client;
}

const changes = (client: MemoryClient) => client.calls.filter(call => call.name === "myDay.change");
const commands = (client: MemoryClient) => changes(client).map(call => call.args[1]);
const deskReads = (client: MemoryClient) => client.calls.filter(call => call.name === "desk").length;
const buttons = (scope: ParentNode, text: string) => Array.from(scope.querySelectorAll("button")).filter(button => button.textContent === text);
const queue = (container: HTMLElement) => container.querySelector('[aria-label="Cards"]')!;
const front = (container: HTMLElement) => queue(container).querySelector(".card")!;

async function click(scope: ParentNode, text: string, index = 0): Promise<void> {
  const button = buttons(scope, text)[index];
  expect(button).toBeDefined();
  await act(async () => button?.click());
}

async function withApp(client: MemoryClient, run: (container: HTMLElement) => Promise<void>, globals: readonly string[] = []): Promise<void> {
  const dom = mountDom(globals);
  try {
    await act(async () => dom.root.render(<App client={client} />));
    await run(dom.container);
  } finally {
    await dom.cleanup();
  }
}

test("a proposed day is one card listing Cortex's tasks in order with their areas, and no task offers Done", () => withApp(stack(dayView({ phase: "proposed" })), async container => {
  const card = front(container);
  expect(card.querySelector(".q")?.textContent).toBe("Your proposed day");
  expect(Array.from(card.querySelectorAll("li")).map(li => li.querySelector("span")?.textContent)).toEqual(["Write the report · Work", "Call the bank · Home", "Plan the offsite · Work"]);
  expect(buttons(container, "Done")).toEqual([]);
  expect(buttons(card, "Not today")).toHaveLength(3);
  expect(queue(container).textContent).toContain("1 card");
}));

test("Start the day sends start with the served ids in served order; after the refresh each task has Done and Not today", async () => {
  const client = stack(dayView({ phase: "proposed" }), command => command.op === "start" ? dayView({ phase: "started" }) : dayView({ phase: "proposed" }));
  await withApp(client, async container => {
    await click(front(container), "Start the day");
    expect(changes(client).map(call => call.args.slice(0, 2))).toEqual([[DAY, { op: "start", ids: ["t1", "t2", "t3"] }]]);
    expect(changes(client)[0]?.args[2]).toEqual(expect.stringMatching(/^[0-9a-f-]{36}$/));
    expect(front(container).querySelector(".q")?.textContent).toBe("Write the report");
    expect(buttons(front(container), "Done")).toHaveLength(1);
    expect(buttons(front(container), "Not today")).toHaveLength(1);
    expect(queue(container).textContent).toContain("4 cards");
  });
});

test("Enter while the proposal is in front starts the day", async () => {
  const client = stack(dayView({ phase: "proposed" }), () => dayView({ phase: "started" }));
  await withApp(client, async () => {
    await act(async () => { document.body.dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" })); });
    expect(commands(client)).toEqual([{ op: "start", ids: ["t1", "t2", "t3"] }]);
  }, ["HTMLElement", "Element"]);
});

test("Not today sends defer; the task leaves and the undo line offers Undo, which sends the receipt and brings it back", async () => {
  const setAside = dayView({ phase: "started", items: ITEMS.slice(1), undos: [{ receipt: "r1", title: "Write the report" }] });
  const client = stack(dayView({ phase: "started" }), command => command.op === "defer" ? setAside : dayView({ phase: "started" }));
  await withApp(client, async container => {
    await click(front(container), "Not today");
    expect(commands(client)).toEqual([{ op: "defer", id: "t1" }]);
    expect(front(container).querySelector(".q")?.textContent).toBe("Call the bank");
    const toast = Array.from(queue(container).querySelectorAll(".toast")).find(el => el.textContent?.includes("Write the report is set aside."));
    expect(toast).toBeDefined();
    await click(toast!, "Undo");
    expect(commands(client).at(-1)).toEqual({ op: "undo", receipt: "r1" });
    expect(front(container).querySelector(".q")?.textContent).toBe("Write the report");
    expect(queue(container).textContent).not.toContain("is set aside.");
  });
});

test("Not today on a proposed day sends defer for that task", async () => {
  const client = stack(dayView({ phase: "proposed" }), () => dayView({ phase: "proposed", items: ITEMS.slice(0, 1).concat(ITEMS.slice(2)) }));
  await withApp(client, async container => {
    await click(front(container), "Not today", 1);
    expect(commands(client)).toEqual([{ op: "defer", id: "t2" }]);
    expect(front(container).textContent).not.toContain("Call the bank");
  });
});

test("Cortex's day undo text is shown as sent with Undo, which sends its receipt", async () => {
  const client = stack(dayView({ phase: "started", dayUndo: { receipt: "d1", text: "Removed Plan the offsite from today." } }));
  await withApp(client, async container => {
    const toast = Array.from(queue(container).querySelectorAll(".toast")).find(el => el.textContent?.includes("Removed Plan the offsite from today."));
    expect(toast).toBeDefined();
    await click(toast!, "Undo");
    expect(commands(client)).toEqual([{ op: "undo", receipt: "d1" }]);
  });
});

test("on a started day the last task is followed by Done for today, which closes the day; a closed day shows no task, proposal or close card", async () => {
  const client = stack(dayView({ phase: "started", items: ITEMS.slice(0, 1) }), command => command.op === "close" ? dayView({ phase: "closed", items: ITEMS.slice(0, 1) }) : dayView({ phase: "started" }));
  await withApp(client, async container => {
    await click(queue(container), "Not now");
    expect(front(container).querySelector(".q")?.textContent).toBe("That is today's list.");
    await click(front(container), "Done for today");
    expect(commands(client)).toEqual([{ op: "close" }]);
    expect(queue(container).querySelector(".card")).toBeNull();
    expect(queue(container).textContent).toContain("Nothing needs you right now.");
  });
});

test("a Studio-owned task offers Open the desk for its slug and no Done", async () => {
  const client = stack(dayView({ phase: "started", studioTasks: [{ id: "t1", slug: "budget-next-year" }] }));
  await withApp(client, async container => {
    const card = front(container);
    expect(card.querySelector(".q")?.textContent).toBe("Write the report");
    expect(buttons(card, "Done")).toEqual([]);
    expect(buttons(card, "Not today")).toHaveLength(1);
    await click(card, "Open the desk");
    expect(buttons(container, "Back to the cards")).toHaveLength(1);
  });
});

test("a 409 shows Cortex's text in the card's error line, re-enables the buttons and leaves the queue until the next refresh", async () => {
  const client = stack(dayView({ phase: "proposed" }), () => ({ ok: false, message: "Your day is already started.", status: 409 }));
  await withApp(client, async container => {
    const reads = deskReads(client);
    await click(front(container), "Start the day");
    const card = front(container);
    expect(card.querySelector('[role="alert"]')?.textContent).toBe("Your day is already started.");
    expect(buttons(card, "Start the day")[0]?.disabled).toBe(false);
    expect(buttons(card, "Not today").every(button => !button.disabled)).toBe(true);
    expect(card.querySelector(".q")?.textContent).toBe("Your proposed day");
    expect(deskReads(client)).toBe(reads);
  });
});

for (const status of [0, 503]) {
  test(`after a day command fails with status ${status}, pressing the button again resends the first request id`, async () => {
    const client = stack(dayView({ phase: "proposed" }), () => ({ ok: false, message: null, status }));
    await withApp(client, async container => {
      await click(front(container), "Start the day");
      await click(front(container), "Start the day");
      const [first, second] = changes(client);
      expect(second?.args[1]).toEqual(first?.args[1]);
      expect(second?.args[2]).toBe(first?.args[2]);
    });
  });
}
