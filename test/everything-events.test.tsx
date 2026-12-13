import { expect, test } from "bun:test";
import { act } from "react";
import { createClient } from "@desk/client";
import { createMemoryClient } from "@desk/memory-client";
import type { MyDayOutline, OutlineCommand } from "@desk/types";
import { App } from "../src/ui/app";
import { pathTo } from "../src/ui/everything/moves";
import { EverythingView } from "../src/ui/everything/view";
import { DATE, outlineFixture, row } from "./fixtures/outline";
import { inputText, mountDom } from "./fixtures/dom";
import { seededApp } from "./fixtures/desk";
import { balanceRows } from "./fixtures/balance";
import recorded from "./fixtures/my-day.json";

async function surface(run: (container: HTMLElement, render: (element: React.ReactNode) => Promise<void>) => Promise<void>) {
  const { root, container, cleanup } = mountDom();
  try { await run(container, async element => { await act(async () => root.render(element)); }); }
  finally {
    await cleanup();
  }
}

const click = async (container: Element, text: string) => {
  const button = Array.from(container.querySelectorAll("button")).find(el => el.textContent === text);
  expect(button).toBeDefined();
  await act(async () => button!.click());
};

const input = async (container: Element, value: string) => {
  const field = container.querySelector<HTMLInputElement>(".outline-add input")!;
  await inputText(field, value);
};

function memoryClient(seed: MyDayOutline = outlineFixture()) {
  let saved = seed;
  const commands: OutlineCommand[] = [];
  const client = createClient(async (_url, init) => {
    if (!init) return Response.json(saved);
    const body = JSON.parse(init.body as string) as { date: string; command: OutlineCommand };
    expect(body.date).toBe(DATE);
    expect(body.command.revision).toBe(saved.revision);
    commands.push(body.command);
    const command = body.command;
    if (command.op === "outline-add") pathTo(saved.outline, command.parent)!.at(-1)!.children.push(row("new", { title: command.title }));
    else if (command.op === "outline-move") {
      const path = pathTo(saved.outline, command.id)!;
      const parent = path.at(-2)!;
      const moving = path.at(-1)!;
      parent.children = parent.children.filter(child => child.id !== command.id);
      pathTo(saved.outline, command.parent)!.at(-1)!.children.splice(command.index, 0, moving);
    } else if (command.op === "outline-remove") {
      const parent = pathTo(saved.outline, command.id)!.at(-2)!;
      parent.children = parent.children.filter(child => child.id !== command.id);
    } else {
      const node = pathTo(saved.outline, command.id)!.at(-1)!;
      node.done = command.op === "outline-complete";
      node.completedAt = node.done ? DATE : undefined;
    }
    saved = { ...saved, revision: saved.revision + 1 };
    return Response.json({ view: saved });
  });
  return { client, commands };
}

test("drill-in frames, grey rows in order, folded Done, importance and weekly share", async () => surface(async (container, render) => {
  await render(<EverythingView client={createClient()} initialDay={outlineFixture()} shares={[{ areaId: "area:work", areaTitle: "Work", completions: 5, actualShare: 0.58, targetShare: 0.45 }]} />);
  await click(container, "Work");
  expect(container.querySelectorAll(".anc")).toHaveLength(1);
  expect(container.textContent).toContain("Importance: 45");
  expect(container.textContent).toContain("Task completions this week");
  expect(container.textContent).toContain("Actual 58% · Target 45%");
  expect(container.textContent).toContain("Completed 5");
  expect(container.textContent).not.toContain("of your time");
  expect(container.querySelector(".balbar i")?.getAttribute("style")).toContain("58%");
  await click(container, "Exercise");
  expect(container.querySelectorAll(".anc")).toHaveLength(2);
  expect(Array.from(container.querySelectorAll(".cur>.vrow,.cur>div>.vrow")).map(el => el.getAttribute("data-row"))).toEqual(["due", "away", "plain", "starts", "late", "weekly"]);
  for (const id of ["away", "starts", "weekly"]) expect(container.querySelector(`[data-row="${id}"]`)?.classList.contains("outline-grey")).toBe(true);
  expect(container.querySelector('[data-row="late"] .outline-warning')?.textContent).toBe("was due last Wed");
  expect(container.querySelector('[data-row="weekly"] .outline-margin')?.textContent).toBe("done last Thu · back Wed · every week");
  expect(container.querySelector(".outline-done")?.hasAttribute("open")).toBe(false);
  expect(container.querySelector(".outline-done summary")?.textContent).toBe("Done · 1");
  expect(container.querySelector('.outline-done [data-row="done"]')).not.toBeNull();
  await click(container, "‹ Work");
  expect(container.querySelector("h2")?.textContent).toBe("Work");
  await click(container, "‹ Outline");
  expect(container.querySelector("h2")?.textContent).toBe("Outline");
}));

test("exhausted repeats fold under Done and can reopen; active repeats stay in place", async () => surface(async (container, render) => {
  const fixture = outlineFixture();
  const project = pathTo(fixture.outline, "project")!.at(-1)!;
  project.children.push(row("exhausted", {
    title: "Finished weekly report", done: true, completedAt: "2026-11-12",
    repeat: { unit: "week", interval: 1 },
    recurrence: { returnsOn: null, reappearsOn: null, finished: true },
  }));
  const { client, commands } = memoryClient(fixture);
  await render(<EverythingView client={client} initialDay={fixture} />);
  expect(container.querySelector('[data-row="area:work"]')?.textContent).toContain("4 later, next back Mon");
  await click(container, "Work");
  await click(container, "Exercise");
  const done = container.querySelector(".outline-done")!;
  expect(done.querySelector("summary")?.textContent).toBe("Done · 2");
  expect(done.hasAttribute("open")).toBe(false);
  expect(done.querySelector('[data-row="exhausted"] .outline-margin')?.textContent).toBe("done last Thu · every week");
  expect(done.querySelector('[data-row="weekly"]')).toBeNull();
  expect(container.querySelector('[data-row="weekly"]')?.classList.contains("outline-grey")).toBe(true);
  await click(done.querySelector('[data-row="exhausted"]')!, "Reopen");
  expect(commands).toEqual([{ op: "outline-reopen", id: "exhausted", revision: 12, confirm: true }]);
  expect(container.querySelector('.outline-done [data-row="exhausted"]')).toBeNull();
  expect(container.querySelector('[data-row="exhausted"]')?.classList.contains("outline-grey")).toBe(false);
}));

test("the unmodified recorded my-day response renders its area and task rows", async () => surface(async (container, render) => {
  await render(<EverythingView client={createClient()} initialDay={recorded as MyDayOutline} />);
  await click(container, "Work");
  expect(container.querySelector(".outline-done summary")?.textContent).toBe("Done · 2");
  for (const task of recorded.outline.children[0]!.children) {
    expect(container.querySelector(`[data-row="${task.id}"] .outline-title`)?.textContent).toBe(task.title);
  }
}));

test("add, menu moves, finish and reopen use each returned revision; drafts stay with their parent", async () => surface(async (container, render) => {
  const { client, commands } = memoryClient();
  await render(<EverythingView client={client} initialDay={outlineFixture()} />);
  await click(container, "Work");
  await click(container, "Exercise");
  await input(container, "A new task");
  await click(container, "‹ Work");
  await input(container, "Area draft");
  await click(container, "Exercise");
  expect(container.querySelector<HTMLInputElement>(".outline-add input")?.value).toBe("A new task");
  await click(container, "Add");
  expect(commands[0]).toEqual({ op: "outline-add", parent: "project", title: "A new task", revision: 12 });
  expect(container.querySelector<HTMLInputElement>(".outline-add input")?.value).toBe("");
  let added = container.querySelector('[data-row="new"]')!;
  await click(added, "Up");
  expect(commands[1]).toEqual({ op: "outline-move", id: "new", parent: "project", index: 6, revision: 13 });
  added = container.querySelector('[data-row="new"]')!;
  await click(added, "Done");
  expect(commands[2]).toEqual({ op: "outline-complete", id: "new", confirm: true, revision: 14 });
  expect(container.querySelector(".outline-done summary")?.textContent).toBe("Done · 2");
  expect(container.querySelector('.outline-done [data-row="new"]')).not.toBeNull();
  await click(container.querySelector('[data-row="new"]')!, "Reopen");
  expect(commands[3]).toEqual({ op: "outline-reopen", id: "new", confirm: true, revision: 15 });
  expect(container.querySelector('.outline-done [data-row="new"]')).toBeNull();
  await click(container.querySelector('[data-row="new"]')!, "Down");
  expect(commands[4]).toMatchObject({ op: "outline-move", index: 7, revision: 16 });
  await click(container.querySelector('[data-row="new"]')!, "Out");
  expect(commands[5]).toMatchObject({ op: "outline-move", parent: "area:work", index: 1, revision: 17 });
  await click(container, "‹ Work");
  expect(container.querySelector<HTMLInputElement>(".outline-add input")?.value).toBe("Area draft");
  const select = container.querySelector<HTMLSelectElement>('[data-row="new"] select')!;
  await act(async () => { select.value = "area:me"; select.dispatchEvent(new window.Event("change", { bubbles: true })); });
  expect(commands[6]).toMatchObject({ op: "outline-move", parent: "area:me", index: 0, revision: 18 });
}));

test("Cortex refusal is shown verbatim, reloads the outline, and keeps typed text", async () => surface(async (container, render) => {
  let reads = 0;
  let writes = 0;
  const latest = outlineFixture(); latest.revision = 99;
  latest.outline.children[0]!.title = "Work from another window";
  const client = createClient(async (_url, init) => {
    if (init) { writes++; return Response.json({ error: "Cortex refused this stale outline." }, { status: 409 }); }
    reads++; return Response.json(latest);
  });
  await render(<EverythingView client={client} initialDay={outlineFixture()} />);
  await click(container, "Work");
  await input(container, "Keep this draft");
  await click(container, "Add");
  expect(reads).toBe(1); expect(writes).toBe(1);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Cortex refused this stale outline.");
  expect(container.querySelector("h2")?.textContent).toBe("Work from another window");
  expect(container.querySelector<HTMLInputElement>(".outline-add input")?.value).toBe("Keep this draft");
}));

test("a row with children can be finished and reopened both in the outline and on its page", async () => surface(async (container, render) => {
  const { client, commands } = memoryClient();
  await render(<EverythingView client={client} initialDay={outlineFixture()} />);
  await click(container, "Work");
  await click(container.querySelector('[data-row="project"]')!, "Done");
  expect(container.querySelector('.outline-done [data-row="project"]')).not.toBeNull();
  await click(container.querySelector('[data-row="project"]')!, "Reopen");
  expect(container.querySelector('.outline-done [data-row="project"]')).toBeNull();
  await click(container, "Exercise");
  const pageAction = () => Array.from(container.querySelectorAll<HTMLButtonElement>(".cur>button")).at(-1)!;
  await act(async () => pageAction().click());
  expect(pageAction().textContent).toBe("Reopen");
  await act(async () => pageAction().click());
  expect(pageAction().textContent).toBe("Done");
  expect(commands.map(command => command.op)).toEqual(["outline-complete", "outline-reopen", "outline-complete", "outline-reopen"]);
  expect(commands.every(command => "id" in command && command.id === "project")).toBe(true);
}));

test("Delete in the row menu asks first, then removes the row", async () => surface(async (container, render) => {
  const { client, commands } = memoryClient();
  await render(<EverythingView client={client} initialDay={outlineFixture()} />);
  await click(container, "Work"); await click(container, "Exercise");
  const asked: string[] = [];
  let answer = false;
  const original = window.confirm;
  window.confirm = (message?: string) => { asked.push(message ?? ""); return answer; };
  try {
    await click(container.querySelector('[data-row="plain"]')!, "Delete");
    expect(commands).toEqual([]);
    expect(container.querySelector('[data-row="plain"]')).not.toBeNull();
    answer = true;
    await click(container.querySelector('[data-row="plain"]')!, "Delete");
    expect(asked).toHaveLength(2);
    expect(commands).toEqual([{ op: "outline-remove", id: "plain", confirm: true, revision: 12 }]);
    expect(container.querySelector('[data-row="plain"]')).toBeNull();
  } finally {
    window.confirm = original;
  }
}));

test("a Delete that Cortex refuses shows its message and keeps the row", async () => surface(async (container, render) => {
  const sent: OutlineCommand[] = [];
  const client = createClient(async (_url, init) => {
    if (!init) return Response.json(outlineFixture());
    sent.push((JSON.parse(init.body as string) as { command: OutlineCommand }).command);
    return Response.json({ error: "Only empty items without source links or completion history can be removed." }, { status: 409 });
  });
  await render(<EverythingView client={client} initialDay={outlineFixture()} />);
  await click(container, "Work");
  const original = window.confirm;
  window.confirm = () => true;
  try {
    await click(container.querySelector('[data-row="project"]')!, "Delete");
  } finally {
    window.confirm = original;
  }
  expect(sent).toEqual([{ op: "outline-remove", id: "project", confirm: true, revision: 12 }]);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Only empty items without source links or completion history can be removed.");
  expect(container.querySelector('[data-row="project"]')).not.toBeNull();
}));

test("drag moves send the source snapshot's revision and drop index", async () => surface(async (container, render) => {
  const { client, commands } = memoryClient();
  await render(<EverythingView client={client} initialDay={outlineFixture()} />);
  await click(container, "Work"); await click(container, "Exercise");
  const moving = container.querySelector('[data-row="plain"]')!;
  const target = container.querySelector('[data-row="due"]')!;
  await act(async () => {
    const start = new window.Event("dragstart", { bubbles: true });
    Object.defineProperty(start, "dataTransfer", { value: { setData() {} } });
    moving.dispatchEvent(start);
  });
  await act(async () => {
    const drop = new window.Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "clientY", { value: 0 });
    target.dispatchEvent(drop);
  });
  expect(commands).toEqual([{ op: "outline-move", id: "plain", parent: "project", index: 0, revision: 12 }]);
}));

test("App switches above the card and keeps the outline draft across Day", async () => surface(async (container, render) => {
  const fixture = outlineFixture();
  const client = createMemoryClient();
  seededApp(client, { myDay: fixture });
  await render(<App client={client} />);
  expect(container.querySelector(".view-switch")!.compareDocumentPosition(container.querySelector(".cards")!) & 4).toBe(4);
  await click(container, "Everything");
  await click(container, "Work");
  await input(container.querySelector(".everything")!, "Still here");
  await click(container, "Day");
  expect(container.querySelector(".everything")?.parentElement?.hidden).toBe(true);
  await click(container, "Everything");
  expect(container.querySelector(".everything .outline-add input")?.getAttribute("value")).toBe("Still here");
}));

test("a zero share stays with its area through reordering and cannot be replaced by another area", async () => surface(async (container, render) => {
  const client = createClient();
  const initialDay = outlineFixture();
  const show = (shares: typeof balanceRows) => render(<EverythingView client={client} initialDay={initialDay} shares={shares} />);
  await show(balanceRows);
  await click(container, "Work");
  for (const order of [balanceRows, balanceRows.toReversed()]) {
    await show(order);
    const line = container.querySelector('[data-balance-area="area:work"]');
    expect(line?.textContent).toContain("Work");
    expect(line?.textContent).toContain("Actual 0% · Target 20%");
    expect(line?.textContent).toContain("Completed 0");
    expect(line?.textContent).not.toContain("96%");
  }
  await show(balanceRows.filter(area => area.areaId !== "area:work"));
  expect(container.textContent).toContain("This week’s share is unavailable.");
  expect(container.querySelector("[data-balance-area]")).toBeNull();
}));
