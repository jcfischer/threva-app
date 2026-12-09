import { expect, test } from "bun:test";
import { act } from "react";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import type { DeskDay, DeskView, MyDayCommand, TodayTask } from "@desk/types";
import { App } from "../src/ui/app";
import { QueueContext } from "../src/ui/cards/act";
import { ProposalCard } from "../src/ui/cards/queue-cards";
import { DAY, seededApp, STARTED, view } from "./fixtures/desk";
import { mountDom } from "./fixtures/dom";

const task = (id: string, title: string, areaTitle: string): TodayTask => ({ task: { id, title }, areaTitle });
const ITEMS = [task("t1", "Write the report", "Work"), task("t2", "Call the bank", "Home"), task("t3", "Plan the offsite", "Work")];
const ALTERNATES = [task("a1", "Water the plants", "Home"), task("a2", "Read the RFC", "Work")];
const OUTLINE = { date: DAY, revision: 1, outline: { id: "root", title: "Everything", ordering: "parallel" as const, weight: 1, children: [] } };

const dayView = (day: Partial<DeskDay>): DeskView => view({ myDay: { ...STARTED, phase: "proposed", date: DAY, items: ITEMS, alternates: ALTERNATES, ...day } });
interface Refusal { ok: false; message: string | null; status: number }

function stack(first: DeskView, answer?: (command: MyDayCommand) => DeskView | Refusal) {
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

const commands = (client: MemoryClient) => client.calls.filter(call => call.name === "myDay.change").map(call => call.args[1]);
const buttons = (scope: ParentNode, text: string) => Array.from(scope.querySelectorAll("button")).filter(button => button.textContent === text || button.getAttribute("aria-label") === text);
const queue = (container: HTMLElement) => container.querySelector('[aria-label="Cards"]')!;
const front = (container: HTMLElement) => queue(container).querySelector(".card")!;
const alternates = (scope: ParentNode) => scope.querySelector(".day-alternates");

async function click(scope: ParentNode, text: string, index = 0): Promise<void> {
  const button = buttons(scope, text)[index];
  expect(button).toBeDefined();
  await act(async () => button?.click());
}

async function withApp(client: MemoryClient, run: (container: HTMLElement) => Promise<void>): Promise<void> {
  const dom = mountDom();
  try {
    await act(async () => dom.root.render(<App client={client} />));
    await run(dom.container);
  } finally {
    await dom.cleanup();
  }
}

test("Swap lists the alternates in served order; choosing one sends draft with that task replaced in served order and closes the list", async () => {
  const client = stack(dayView({}), () => dayView({ items: [ITEMS[0], ALTERNATES[1], ITEMS[2]], alternates: [ALTERNATES[0], ITEMS[1]] }));
  await withApp(client, async container => {
    await click(front(container), "Swap", 1);
    const list = alternates(front(container));
    expect(Array.from(list?.querySelectorAll("button") ?? []).map(button => button.textContent)).toEqual(["Water the plants", "Read the RFC"]);
    expect(commands(client)).toEqual([]);
    await click(list!, "Read the RFC");
    expect(commands(client)).toEqual([{ op: "draft", ids: ["t1", "a2", "t3"] }]);
    expect(alternates(front(container))).toBeNull();
    expect(Array.from(front(container).querySelectorAll("li")).map(li => li.querySelector("span")?.textContent)).toEqual(["Write the report · Work", "Read the RFC · Work", "Plan the offsite · Work"]);
  });
});

test("Swap with no alternates says no other task is available and sends nothing", async () => {
  const client = stack(dayView({ alternates: [] }));
  await withApp(client, async container => {
    await click(front(container), "Swap");
    expect(alternates(front(container))?.textContent).toBe("No other task is available today.");
    expect(commands(client)).toEqual([]);
  });
});

test("Just one thing sends draft with the first served id, and is disabled on an empty day", async () => {
  const client = stack(dayView({}), () => dayView({ items: ITEMS.slice(0, 1) }));
  await withApp(client, async container => {
    await click(front(container), "Just one thing");
    expect(commands(client)).toEqual([{ op: "draft", ids: ["t1"] }]);
    expect(front(container).querySelectorAll("li")).toHaveLength(1);
  });
  const dom = mountDom();
  try {
    await act(async () => dom.root.render(
      <QueueContext.Provider value={{ client: createMemoryClient(), refresh: () => {}, myDayDate: DAY }}>
        <ProposalCard day={dayView({ items: [] }).myDay!} />
      </QueueContext.Provider>,
    ));
    expect(buttons(dom.container, "Just one thing")[0]?.disabled).toBe(true);
  } finally {
    await dom.cleanup();
  }
});

test("Fresh proposal sends propose", async () => {
  const client = stack(dayView({}));
  await withApp(client, async container => {
    await click(front(container), "Fresh proposal");
    expect(commands(client)).toEqual([{ op: "propose" }]);
  });
});

test("the limit reads Up to {cap} tasks today; minus and plus send cap one lower and one higher", async () => {
  const client = stack(dayView({ cap: 3 }), command => command.op === "cap" ? dayView({ cap: command.cap, items: ITEMS.slice(0, command.cap), capsOverridden: true }) : dayView({}));
  await withApp(client, async container => {
    expect(front(container).textContent).toContain("Up to 3 tasks today");
    await click(front(container), "Fewer tasks");
    expect(commands(client)).toEqual([{ op: "cap", cap: 2 }]);
    expect(front(container).textContent).toContain("Up to 2 tasks today");
    expect(front(container).querySelectorAll("li")).toHaveLength(2);
    await click(front(container), "More tasks");
    expect(commands(client).at(-1)).toEqual({ op: "cap", cap: 3 });
  });
});

test("minus is disabled at 1 and plus at 7", async () => {
  await withApp(stack(dayView({ cap: 1, items: ITEMS.slice(0, 1) })), async container => {
    expect(front(container).textContent).toContain("Up to 1 task today");
    expect(buttons(front(container), "Fewer tasks")[0]?.disabled).toBe(true);
    expect(buttons(front(container), "More tasks")[0]?.disabled).toBe(false);
  });
  await withApp(stack(dayView({ cap: 7 })), async container => {
    expect(buttons(front(container), "Fewer tasks")[0]?.disabled).toBe(false);
    expect(buttons(front(container), "More tasks")[0]?.disabled).toBe(true);
  });
});

test("an overridden limit shows the usual limit and Use my usual limit, which sends reset-caps; a usual limit shows neither", async () => {
  const client = stack(dayView({ cap: 2, capsOverridden: true, configuredCaps: { cap: 5, topN: 3 } }), () => dayView({ cap: 5, capsOverridden: false }));
  await withApp(client, async container => {
    expect(front(container).textContent).toContain("Your usual limit is 5.");
    await click(front(container), "Use my usual limit");
    expect(commands(client)).toEqual([{ op: "reset-caps" }]);
    expect(front(container).textContent).not.toContain("Your usual limit is");
    expect(buttons(front(container), "Use my usual limit")).toEqual([]);
  });
});

test("a started or closed day shows none of the proposal controls", async () => {
  for (const phase of ["started", "closed"] as const) {
    await withApp(stack(dayView({ phase, capsOverridden: true })), async container => {
      for (const text of ["Swap", "Just one thing", "Fresh proposal", "Fewer tasks", "More tasks", "Use my usual limit"]) expect(buttons(container, text)).toEqual([]);
      expect(container.textContent).not.toContain("tasks today");
    });
  }
});

test("a 409 shows Cortex's text as sent, re-enables the buttons and keeps the swap list open", async () => {
  const client = stack(dayView({}), () => ({ ok: false, message: "Your day is already started.", status: 409 }));
  await withApp(client, async container => {
    await click(front(container), "Swap");
    await click(alternates(front(container))!, "Water the plants");
    const card = front(container);
    expect(commands(client)).toEqual([{ op: "draft", ids: ["a1", "t2", "t3"] }]);
    expect(card.querySelector('[role="alert"]')?.textContent).toBe("Your day is already started.");
    expect(Array.from(alternates(card)?.querySelectorAll("button") ?? []).map(button => button.textContent)).toEqual(["Water the plants", "Read the RFC"]);
    expect(Array.from(card.querySelectorAll("button")).every(button => !button.disabled)).toBe(true);
  });
});
