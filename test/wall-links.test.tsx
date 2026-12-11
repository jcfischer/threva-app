import { expect, spyOn, test } from "bun:test";
import { act } from "react";
import type { Window as HappyWindow } from "happy-dom";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import type { DeskEvent } from "@desk/types";
import { App } from "../src/ui/app";
import { seededApp, view } from "./fixtures/desk";
import { CODEMIRROR_GLOBALS, mountDom } from "./fixtures/dom";
import { FIRST_CHOICE, LONG_CHOICE, wallDay } from "./fixtures/wall-now";

const origin = "http://localhost:8790/";
const wallUrl = new URL("?view=wall", origin).href;
const hour = 60 * 60_000;
const now = new Date(2026, 10, 17, 10).getTime();

function mountApp(client: MemoryClient) {
  const dom = mountDom(CODEMIRROR_GLOBALS);
  return {
    ...dom,
    async open(url: string) {
      await act(async () => dom.root.render(null));
      (window as unknown as HappyWindow).happyDOM.setURL(url);
      await act(async () => dom.root.render(<App client={client} />));
    },
  };
}

function wallLink(container: HTMLElement, title: string, viewName: "task" | "meeting", params: Record<string, string>) {
  const anchor = [...container.querySelectorAll("a")].find(a => (a.querySelector("strong") ?? a).textContent === title);
  expect(anchor).toBeDefined();
  expect(anchor!.target).toBe("_blank");
  expect(anchor!.relList.contains("noopener")).toBe(true);
  const url = new URL(anchor!.href);
  expect(url.origin).toBe(new URL(origin).origin);
  expect(url.searchParams.get("view")).toBe(viewName);
  expect(Object.fromEntries(new URLSearchParams(url.hash.slice(1)))).toEqual(params);
  return url.href;
}

test.each([
  [{ kind: "manual", id: "review" }, LONG_CHOICE, "review"],
  [{ kind: "automatic" }, FIRST_CHOICE, "invite"],
] as const)("a Wall task opens its exact Everything row", async (selection, title, key) => {
  const client = createMemoryClient();
  const myDay = structuredClone(wallDay(Date.now(), selection));
  const selected = myDay.items.find(item => item.task.id === key)!;
  const encodedKey = `task:${key} &#+`;
  selected.task.id = encodedKey;
  if (selection.kind === "manual") myDay.work.selection = { kind: "manual", id: encodedKey };
  myDay.outline.children[0].children.unshift({
    id: "same-title", title, children: [], ordering: "parallel", weight: 1,
  });
  selected.task.note = "The note on the selected task.";
  seededApp(client);
  client.seed("myDay", { ok: true, data: myDay });
  const app = mountApp(client);
  try {
    await app.open(wallUrl);
    expect(app.container.textContent).not.toContain(selected.task.note);
    const task = wallLink(app.container, title, "task", { key: encodedKey });
    await app.open(task);
    expect(app.container.querySelector(".cur h2")?.textContent).toBe(title);
    expect(app.container.querySelector(".cm-content")?.textContent).toBe(selected.task.note);
  } finally {
    await app.cleanup();
  }
});

test.each([
  { calendar: "today", time: now, start: now + hour, url: "https://example.test/private-room" },
  { calendar: "ahead", time: now + 9 * hour, start: now + 25 * hour, url: "javascript:alert(1)" },
] as const)("a Wall meeting opens the right occurrence and keeps event details off Wall", async ({ calendar, time, start, url }) => {
  const clock = spyOn(Date, "now").mockReturnValue(time);
  const client = createMemoryClient();
  const event: DeskEvent = {
    kind: "meeting", title: "Design review", key: "meeting:shared &#+",
    at: start, end: start + hour, note: "Private meeting notes", url,
  };
  const other = { ...event, title: "Other occurrence", at: start + 2 * hour, end: start + 3 * hour };
  seededApp(client, { desk: view({ [calendar]: [other, event] }) });
  const app = mountApp(client);
  try {
    await app.open(wallUrl);
    const detail = wallLink(app.container, event.title, "meeting", { key: event.key, at: String(start) });
    expect(app.container.innerHTML).not.toContain(event.note!);
    expect(app.container.innerHTML).not.toContain(url);
    if (calendar === "today") {
      const free = [...app.container.querySelectorAll(".wall-next-row")].find(row => row.querySelector("strong")?.textContent === "Free time");
      expect(free).toBeDefined();
      expect(free!.querySelector("a")).toBeNull();
    }

    await app.open(detail);
    expect(app.container.querySelector("h1")?.textContent).toBe(event.title);
    expect(app.container.textContent).toContain(event.note!);
    const hrefs = [...app.container.querySelectorAll("a")].map(a => a.getAttribute("href"));
    if (calendar === "today") expect(hrefs).toContain(url);
    else expect(hrefs).not.toContain(url);
  } finally {
    try {
      await app.cleanup();
    } finally {
      clock.mockRestore();
    }
  }
});
