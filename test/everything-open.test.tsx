import { fakeClock } from "./fixtures/wall-clock";
import { POLL_MS } from "../src/ui/queue/use-desk";
import { expect, test } from "bun:test";
import { act } from "react";
import { createClient } from "@desk/client";
import { EverythingView } from "../src/ui/everything/view";
import { served } from "./fixtures/desk";
import { inputText, mountDom } from "./fixtures/dom";
import { openTasksFixture, row } from "./fixtures/outline";

async function surface(run: (container: HTMLElement, fixture: ReturnType<typeof openTasksFixture>, fail: (value: boolean) => void) => Promise<void>) {
  const { root, container, cleanup } = mountDom();
  const fixture = openTasksFixture();
  const { day } = fixture;
  let failed = false;
  const client = createClient(async () => failed ? Response.json({ error: "Offline" }, { status: 503 }) : Response.json(served(day)));
  try {
    await act(async () => root.render(<EverythingView client={client} />));
    await run(container, fixture, value => { failed = value; });
  } finally {
    await cleanup();
  }
}

async function click(container: Element, label: string) {
  const button = Array.from(container.querySelectorAll("button")).find(b => b.textContent === label);
  expect(button, label).toBeDefined();
  await act(async () => button!.click());
}

test("open tasks reach nested leaves by ID, preserve the tree and reflect completion and reopening", async () => surface(async (container, { room }) => {
  await click(container, "Work");
  await click(container, "Exercise");
  await click(container, "Open tasks");
  const ids = () => Array.from(container.querySelectorAll("[data-open-task]"), el => el.getAttribute("data-open-task"));
  expect(ids()).toEqual(["due", "plain", "late", "room", "list", "tables", "keys"]);
  expect(container.querySelector('[data-open-task="late"]')?.textContent).toContain("was due last Wed");
  expect(container.querySelector('[data-open-task="room"]')?.textContent).toContain("Club › Committee");
  room.done = true;
  await click(container, "Reload");
  expect(ids()).not.toContain("room");
  room.done = false;
  await click(container, "Reload");
  expect(ids()).toHaveLength(7);
  await click(container, "Hierarchy");
  expect(container.querySelector("h2")?.textContent).toBe("Exercise");
}));

test("failed reads cannot claim an empty or current list, and Studio containers are not tasks", async () => surface(async (container, { day }, fail) => {
  await click(container, "Open tasks");
  fail(true);
  await click(container, "Reload");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("out of date");
  day.outline.children = [row("area:a", { children: [row("thread")] })];
  day.studioProjects = [{ id: "thread", slug: "topic", state: "active", openNotes: 0 }];
  fail(false);
  await click(container, "Reload");
  expect(container.textContent).toContain("No open tasks");
  fail(true);
  await click(container, "Reload");
  expect(container.textContent).not.toContain("No open tasks");
}));

test("a regressed revision and an unavailable Studio cannot become an empty list", async () => surface(async (container, { day }) => {
  await click(container, "Open tasks");
  day.revision--;
  day.outline.children = [];
  await click(container, "Reload");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("out of date");
  expect(container.querySelectorAll("[data-open-task]")).toHaveLength(7);
  day.revision += 2;
  day.studioStatus = "unavailable";
  day.studioTasks = [{ id: "unknown", slug: "unknown" }];
  day.outline.children = [row("area:a", { children: [row("unknown")] })];
  await click(container, "Reload");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Studio is unavailable");
  expect(container.querySelectorAll("[data-open-task]")).toHaveLength(0);
  expect(container.textContent).not.toContain("No open tasks");
}));

test("slow polls publish their result even when several refresh intervals pass", async () => {
  const { root, container, cleanup } = mountDom();
  const clock = fakeClock(Date.now());
  const { day } = openTasksFixture();
  const pending: ((response: Response) => void)[] = [];
  let delay = false;
  const client = createClient(async () => delay ? new Promise<Response>(resolve => pending.push(resolve)) : Response.json(served(day)));
  try {
    await act(async () => root.render(<EverythingView client={client} />));
    await click(container, "Open tasks");
    delay = true;
    await act(async () => clock.advance(3 * POLL_MS));
    await act(async () => { pending.shift()!(Response.json({ error: "Offline" }, { status: 503 })); });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("out of date");
    expect(pending).toHaveLength(0);
    day.outline.children = [];
    await act(async () => clock.advance(3 * POLL_MS));
    await act(async () => { pending.shift()!(Response.json(served(day))); });
    expect(container.textContent).toContain("No open tasks");
    expect(pending).toHaveLength(0);
  } finally {
    clock.restore();
    await cleanup();
  }
});

test("leaving the list keeps the current outline without reading it again", async () => {
  const { root, container, cleanup } = mountDom();
  const { day } = openTasksFixture();
  let reads = 0;
  const client = createClient(async () => {
    reads++;
    return Response.json(served(day));
  });
  try {
    await act(async () => root.render(<EverythingView client={client} />));
    await click(container, "Open tasks");
    const before = reads;
    await click(container, "Hierarchy");
    expect(reads).toBe(before);
  } finally {
    await cleanup();
  }
});

function searchField(container: Element) {
  const input = container.querySelector<HTMLInputElement>('input[type="search"]');
  expect(input).not.toBeNull();
  return input!;
}

test("task search combines words in titles and parent paths without reordering or merging duplicate titles", async () => surface(async (container, { room }) => {
  await click(container, "Open tasks");
  const field = searchField(container);
  const ids = () => Array.from(container.querySelectorAll("[data-open-task]"), row => row.getAttribute("data-open-task"));
  await inputText(field, "  ROOM ");
  expect(ids()).toEqual(["plain", "room"]);
  expect(container.querySelector('[role="status"]')?.textContent).toContain("2 matches");
  await inputText(field, "club committee");
  expect(ids()).toEqual(["room", "list", "tables", "keys"]);
  await inputText(field, "Committee room");
  expect(ids()).toEqual(["room"]);
  await act(async () => container.querySelector<HTMLButtonElement>('[data-open-task="room"]')!.click());
  expect(container.querySelector("h2")?.textContent).toBe("Book the room");
  expect(container.textContent).toContain("Committee");
  await click(container, "Open tasks");
  expect(searchField(container).value).toBe("Committee room");
  expect(ids()).toEqual(["room"]);
  room.done = true;
  await click(container, "Reload");
  expect(ids()).toEqual([]);
  expect(container.textContent).toContain("No matches in this list.");
  await click(container, "Clear filter");
  expect(searchField(container).value).toBe("");
  expect(ids()).toEqual(["due", "plain", "late", "list", "tables", "keys"]);
}));

test("a search with no visible matches keeps partial and stale warnings through recovery", async () => surface(async (container, { day }, fail) => {
  day.studioStatus = "unavailable";
  day.studioTasks = [{ id: "room", slug: "topic" }];
  await click(container, "Open tasks");
  await inputText(searchField(container), "club room");
  expect(container.textContent).toContain("Studio is unavailable");
  expect(container.textContent).toContain("No matches in this list.");
  expect(container.textContent).not.toContain("No open tasks");
  expect(container.querySelectorAll("[data-open-task]")).toHaveLength(0);
  fail(true);
  await click(container, "Reload");
  expect(container.textContent).toContain("out of date");
  expect(container.textContent).toContain("No matches in this list.");
  day.studioStatus = "synced";
  fail(false);
  await click(container, "Reload");
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(container.querySelectorAll("[data-open-task]")).toHaveLength(1);
  expect(container.querySelector('[role="status"]')?.textContent).toContain("1 match");
}));

test("filtering reuses titles and priorities until a fresh snapshot arrives, even at the same revision", async () => {
  const { root, container, cleanup } = mountDom();
  const { day, room } = openTasksFixture();
  let title = "Schedule meeting";
  let priorityReads = 0;
  day.priority = {
    date: day.date, revision: day.revision, coverage: "complete",
    items: [{ get id() { priorityReads++; return "room"; }, reason: "manual" }],
  };
  let reads = 0;
  Object.defineProperty(room, "title", { get() { reads++; return title; } });
  const client = createClient(async () => Response.json(served(day)));
  try {
    await act(async () => root.render(<EverythingView client={client} initialDay={day} />));
    await click(container, "Open tasks");
    const field = searchField(container);
    await inputText(field, "updated");
    const before = reads;
    const beforePriority = priorityReads;
    expect(beforePriority).toBeGreaterThan(0);
    await inputText(field, "updated title");
    expect(reads).toBe(before);
    expect(priorityReads).toBe(beforePriority);
    expect(container.textContent).toContain("No matches in this list.");
    title = "Updated title";
    await click(container, "Reload");
    expect(container.querySelector('[data-open-task="room"]')?.textContent).toContain(title);
  } finally {
    await cleanup();
  }
});

test("working hand-offs group by task identity while ready and failed tasks stay with me", async () => surface(async (container, { day }) => {
  await click(container, "Open tasks");
  const delegated = () => container.querySelector('section[aria-label="Delegated"]');
  const task = (id: string) => container.querySelector(`[data-open-task="${id}"]`);
  expect(delegated()).toBeNull();
  day.handoffs = {
    room: { state: "working", line: "With Iris" },
    plain: { state: "ready", line: "Aster has an answer." },
    keys: { state: "failed", line: "Missing address" },
    done: { state: "working", line: "Old hand-off" },
    missing: { state: "working", line: "Unlinked hand-off" },
  };
  await click(container, "Reload");
  expect(delegated()?.querySelectorAll("[data-open-task]")).toHaveLength(1);
  expect(delegated()?.contains(task("room"))).toBe(true);
  expect(task("room")?.textContent).toContain("With Iris");
  expect(task("plain")?.textContent).toContain("Ready for review");
  expect(task("keys")?.textContent).toContain("Hand-off failed");
  expect(container.querySelectorAll("[data-open-task]")).toHaveLength(7);
  expect(container.textContent).not.toContain("Old hand-off");
  expect(container.textContent).not.toContain("Unlinked hand-off");
  const field = searchField(container);
  await inputText(field, "work");
  expect(delegated()).toBeNull();
  await inputText(field, "club room");
  expect(delegated()?.contains(task("room"))).toBe(true);
  day.handoffs = {};
  await click(container, "Reload");
  expect(delegated()).toBeNull();
  expect(task("room")?.textContent).not.toContain("With Iris");
  expect(task("room")?.textContent).toContain("Book the room");
}));

test("Priority keeps served order within each group, keeps unranked tasks and never revives hidden rows", async () => surface(async (container, { day }, fail) => {
  await click(container, "Open tasks");
  const ids = () => Array.from(container.querySelectorAll("[data-open-task]"), el => el.getAttribute("data-open-task"));
  const outline = ["due", "plain", "late", "list", "keys", "room", "tables"];
  const priority = ["keys", "late", "plain", "due", "list", "tables", "room"];
  expect(container.textContent).toContain("Priority is unavailable");
  day.handoffs = {
    keys: { state: "failed", line: "Missing address" },
    plain: { state: "ready", line: "Needs review" },
    tables: { state: "working", line: "In progress" },
    room: { state: "working", line: "In progress" },
  };
  day.priority = {
    date: day.date, revision: day.revision, coverage: "partial",
    items: [{ id: "keys", reason: "manual" }, { id: "away", reason: "due" }, { id: "late", reason: "due" },
      { id: "done", reason: "focus" }, { id: "tables", reason: "focus" }, { id: "plain", reason: "balance" }],
  };
  await click(container, "Reload");
  expect(ids()).toEqual(priority);
  expect(container.textContent).toContain("Priorities are incomplete");
  expect(container.querySelector('[data-open-task="keys"]')?.textContent).toContain("Your choice");
  expect(container.querySelector('[data-open-task="due"]')?.textContent).toContain("Unranked");
  expect(container.querySelector('[data-open-task="plain"]')?.textContent).toContain("Ready for review");
  await click(container, "Outline");
  expect(ids()).toEqual(outline);
  await click(container, "Priority");
  fail(true);
  await click(container, "Reload");
  expect(ids()).toEqual(outline);
  expect(container.textContent).toContain("Priority is unavailable");
  fail(false);
  day.priority.date = "2001-01-01";
  await click(container, "Reload");
  expect(ids()).toEqual(outline);
  day.priority.date = day.date;
  day.revision++;
  await click(container, "Reload");
  expect(ids()).toEqual(outline);
  day.priority.revision = day.revision;
  day.priority.coverage = "complete";
  await click(container, "Reload");
  expect(ids()).toEqual(priority);
  expect(container.textContent).not.toContain("Priorities are incomplete");
}));
