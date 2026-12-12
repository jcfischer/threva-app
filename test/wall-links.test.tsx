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

test.each([
  [{ kind: "manual", id: "review" }, LONG_CHOICE, "review"],
  [{ kind: "automatic" }, FIRST_CHOICE, "invite"],
] as const)("a Day task bookmark opens its exact Everything row", async (selection, title, key) => {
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
    await app.open(origin + "?view=task#" + new URLSearchParams({ key: encodedKey }).toString());
    expect(app.container.querySelector(".cur h2")?.textContent).toBe(title);
    expect(app.container.querySelector(".cm-content")?.textContent).toBe(selected.task.note);
  } finally {
    await app.cleanup();
  }
});

test.each([
  { calendar: "today", time: now, start: now + hour, url: "https://example.test/private-room" },
  { calendar: "ahead", time: now + 9 * hour, start: now + 25 * hour, url: "javascript:alert(1)" },
] as const)("a Day meeting bookmark opens the right occurrence", async ({ calendar, time, start, url }) => {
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
    await app.open(origin + "?view=meeting#" + new URLSearchParams({ key: event.key, at: String(start) }).toString());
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
