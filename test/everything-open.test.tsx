import { fakeClock } from "./fixtures/wall-clock";
import { POLL_MS } from "../src/ui/queue/use-desk";
import { expect, test } from "bun:test";
import { act } from "react";
import { createClient } from "@desk/client";
import { EverythingView } from "../src/ui/everything/view";
import { served } from "./fixtures/desk";
import { mountDom } from "./fixtures/dom";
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
