import { readyEmptySnapshot } from "./fixtures/wall-live-work";
import { expect, spyOn, test } from "bun:test";
import { act } from "react";
import type { Window as HappyWindow } from "happy-dom";
import { createMemoryClient } from "@desk/memory-client";
import { App } from "../src/ui/app";
import { en } from "../src/ui/i18n/en";
import { item, seededApp, studio, thread, view } from "./fixtures/desk";
import { mountDom } from "./fixtures/dom";

const DECISION = item({ key: "decision", kind: "decision", title: "Confirm the venue", detail: { summary: "Private decision body", links: [] } });
const HANDOFF = item({ key: "handoff", kind: "mail-handoff", title: "Review the draft reply", score: 10, actions: [{ id: "open", role: "secondary", wired: true }] });
const WAITING = thread("waiting", true);
const FAILURE = { ok: false, status: 503, message: null } as const;

function mountWall(desk = view(), topics = studio()) {
  const dom = mountDom();
  const browser = window as unknown as HappyWindow;
  browser.happyDOM.setURL("http://localhost/?view=wall");
  const client = createMemoryClient();
  seededApp(client, { desk });
  client.seed("liveWork", { ok: true, data: readyEmptySnapshot });
  client.seed("studio", { ok: true, data: topics });
  const panel = () => dom.container.querySelector('section[aria-labelledby="wall-needs"]')!;
  return {
    client,
    mount: () => act(async () => dom.root.render(<App client={client} />)),
    panel,
    titles: () => [...panel().querySelectorAll("li")].map(li => li.textContent),
    cleanup: dom.cleanup,
  };
}

test("Needs you shows the first three Day attention titles and the remaining count", async () => {
  const lower = item({ key: "handoff-2", kind: "mail-handoff", title: "Check the invoice", score: 2 });
  const irrelevant = item({ key: "mail", kind: "mail", title: "Ordinary mail", score: 100 });
  const wall = mountWall(view({ items: [lower, DECISION, HANDOFF, irrelevant] }), studio(thread("quiet", false), WAITING));
  try {
    await wall.mount();
    expect(wall.titles()).toEqual([DECISION.title, HANDOFF.title, lower.title]);
    expect(wall.panel().textContent).toContain("Show 1 more");
    expect(wall.panel().textContent).not.toMatch(/Private decision body|Ordinary mail|Question quiet/);
    const toggle = wall.panel().querySelector("button")!;
    await act(async () => toggle.click());
    expect(wall.titles()).toEqual([DECISION.title, HANDOFF.title, lower.title, WAITING.question]);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const links = [...wall.panel().querySelectorAll("a")];
    expect(links.map(link => new URLSearchParams(link.hash.slice(1)).get("key"))).toEqual([
      "i:decision", "i:handoff", "i:handoff-2", "t:waiting",
    ]);
    expect(links.every(link => link.target === "_blank" && link.rel === "noopener")).toBe(true);
    await act(async () => toggle.click());
    expect(wall.titles()).toHaveLength(3);
  } finally {
    await wall.cleanup();
  }
});

test("Needs you keeps available items and withholds the empty state through partial failure and recovery", async () => {
  const wall = mountWall(view({ items: [DECISION, HANDOFF] }), studio(WAITING));
  let now = Date.now();
  const clock = spyOn(Date, "now").mockImplementation(() => now);
  const refresh = () => act(async () => {
    now += 1500;
    window.dispatchEvent(new window.Event("online"));
  });
  try {
    await wall.mount();
    expect(wall.titles()).toEqual([DECISION.title, HANDOFF.title, WAITING.question]);

    wall.client.seed("studio", FAILURE);
    await refresh();
    expect(wall.titles()).toEqual([DECISION.title, HANDOFF.title]);
    expect(wall.panel().textContent).toContain(en["wall.attention.partial"]);

    wall.client.seed("desk", { ok: true, data: view() });
    await refresh();
    expect(wall.titles()).toEqual([]);
    expect(wall.panel().textContent).toContain(en["wall.attention.partial"]);
    expect(wall.panel().textContent).not.toContain(en["wall.attention.empty"]);

    wall.client.seed("studio", { ok: true, data: studio(WAITING) });
    await refresh();
    expect(wall.titles()).toEqual([WAITING.question]);
    expect(wall.panel().textContent).not.toContain(en["wall.attention.partial"]);

    wall.client.seed("studio", { ok: true, data: studio(thread("quiet", false)) });
    await refresh();
    expect(wall.titles()).toEqual([]);
    expect(wall.panel().textContent).toContain(en["wall.attention.empty"]);
  } finally {
    clock.mockRestore();
    await wall.cleanup();
  }
});

test("an attention link opens the exact card even behind another item, and a missing key never opens a substitute", async () => {
  const dom = mountDom();
  const browser = window as unknown as HappyWindow;
  const client = createMemoryClient();
  const other = item({ ...DECISION, key: "item #2 & +", title: "Second decision" });
  seededApp(client, { desk: view({ items: [DECISION, other] }) });
  try {
    browser.happyDOM.setURL("http://localhost/?view=attention#key=i%3Adecision");
    await act(async () => dom.root.render(<App client={client} />));
    expect(dom.container.querySelector(".cards .q")?.textContent).toBe(DECISION.title);
    for (const key of [other.key, "removed"]) {
      browser.happyDOM.setURL("http://localhost/?view=attention#" + new URLSearchParams({ key: "i:" + key }).toString());
      await act(async () => window.dispatchEvent(new window.Event("hashchange")));
      expect(dom.container.querySelector(".cards .q")?.textContent).toBe(key === other.key ? other.title : undefined);
      if (key === "removed") expect(dom.container.textContent).toContain(en["wall.attention.gone"]);
    }
    expect(client.calls.every(call => ["contract", "desk", "myDay", "studio"].includes(call.name))).toBe(true);
  } finally {
    await dom.cleanup();
  }
});
