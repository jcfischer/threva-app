import { expect, mock, test } from "bun:test";
import type { Window as HappyWindow } from "happy-dom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import { App } from "../src/ui/app";
import type { Notifier } from "../src/ui/queue/notifier";
import { POLL_MS } from "../src/ui/queue/use-desk";
import { item, studio, thread, view } from "./fixtures/desk";
import { inputText, mountDom } from "./fixtures/dom";
import { fakeClock } from "./fixtures/wall-clock";
import { FIRST_CHOICE, LONG_CHOICE, wallDay } from "./fixtures/wall-now";

const MINUTE = 60_000;
const START = new Date(2026, 10, 17, 10).getTime();
const DAY_URL = "http://localhost:8790/";
const PINNED = "Check the venue";
const DRAFT = "Draft the workshop reminder";
const URGENT = item({
  kind: "mail", key: "urgent", title: "Synthetic urgent mail",
  interrupt: { delivery: "pending", reason: { code: "mail.vip", target: "ada@example.org" } },
});

const ready = <T,>(data: T) => ({ ok: true, data }) as const;
const failed = { ok: false, status: 503, message: null } as const;

function snapshot(choice: string, waiting: string, meeting: string, revision: number, urgent = true) {
  const queue = [
    item({ kind: "sensor", key: "first", title: "Workshop logistics", score: 10 }),
    item({ kind: "sensor", key: "venue", title: PINNED, interrupt: URGENT.interrupt }),
  ];
  if (urgent) queue.unshift(URGENT);
  return {
    desk: view({ items: queue, today: [{ kind: "meeting", key: "next", title: meeting, at: START + 10 * MINUTE, end: START + 40 * MINUTE }] }),
    studio: studio(thread(waiting, true)),
    myDay: wallDay(START, { kind: "manual", id: choice }, revision),
  };
}

function connect(client: MemoryClient, read: () => ReturnType<typeof snapshot> | null, studioAvailable: () => boolean) {
  client.seed("desk", () => { const data = read(); return data ? ready(data.desk) : failed; });
  client.seed("studio", () => { const data = read(); return data && studioAvailable() ? ready(data.studio) : failed; });
  client.seed("myDay", () => { const data = read(); return data ? ready(data.myDay) : failed; });
}

function button(container: HTMLElement, label: string) {
  const match = [...container.querySelectorAll("button")].find(node => node.textContent === label);
  if (!match) throw new Error(`Missing button "${label}"`);
  return match;
}

const click = (element: HTMLElement) => act(async () => element.click());

test("Wall refreshes beside Day, stays private during an outage, and reveals current work without writes or duplicate alerts", async () => {
  const day = mountDom();
  const clock = fakeClock(START);
  const browser = window as unknown as HappyWindow;
  const wall = document.createElement("div");
  document.body.append(wall);
  const wallRoot = createRoot(wall);
  const dayClient = createMemoryClient();
  const wallClient = createMemoryClient();
  let data: ReturnType<typeof snapshot> | null = snapshot("invite", "venue", "Room walkthrough", 1, false);
  let studioOnline = true;
  for (const client of [dayClient, wallClient]) connect(client, () => data, () => studioOnline);
  const wallNotify = mock<Notifier["notify"]>(() => {});
  const dayNotify = mock<Notifier["notify"]>(() => {});
  const notifier = {
    notify: dayNotify, hidden: () => true, permission: () => "granted", requestPermission: async () => "granted", focus: () => {},
  } satisfies Notifier;
  const advance = () => act(async () => clock.advance(POLL_MS));
  const wallCalls = () => wallClient.calls.map(call => call.name);
  const field = () => day.container.querySelector<HTMLInputElement>(".bar1 input")!;
  const panel = (name: string) => wall.querySelector(`[aria-labelledby="wall-${name}"]`)?.textContent;
  const source = (name: string) => wall.querySelector(`[data-wall-source="${name}"]`);
  const expectDay = () => {
    expect(window.location.href).toBe(DAY_URL);
    expect(button(day.container, "Day").getAttribute("aria-pressed")).toBe("true");
    expect(day.container.querySelector(".cards .card .q")?.textContent).toBe(PINNED);
    expect(field().value).toBe(DRAFT);
  };

  try {
    browser.happyDOM.setURL(DAY_URL);
    await act(async () => day.root.render(<App client={dayClient} notifier={notifier} />));
    await click(button(day.container, "Keep on top"));
    const originalField = field();
    originalField.focus();
    await inputText(originalField, DRAFT);
    await act(async () => originalField.dispatchEvent(new window.KeyboardEvent("keyup", { bubbles: true, key: DRAFT.at(-1) })));
    expect(day.container.querySelector(".bar1 [role=listbox]")).toBeTruthy();

    const link = day.container.querySelector<HTMLAnchorElement>(".open-wall")!;
    expect(link.target).toBe("_blank");
    browser.happyDOM.setURL(link.href);
    await act(async () => wallRoot.render(<App client={wallClient} notifier={{ ...notifier, notify: wallNotify }} />));
    browser.happyDOM.setURL(DAY_URL);

    expect(panel("needs")).toContain("Question venue?");
    expect(panel("now")).toContain(FIRST_CHOICE);
    expect(panel("next")).toContain("Room walkthrough");
    expectDay();

    const nextMeeting = "Review the workshop schedule with the organizers before confirming rooms and equipment for the remaining sessions";
    data = snapshot("review", "equipment", nextMeeting, 2);
    await advance();
    expect(panel("needs")).toContain("Question equipment?");
    expect(panel("needs")).not.toContain("Question venue?");
    expect(panel("now")).toContain(LONG_CHOICE);
    expect(panel("now")).not.toContain(FIRST_CHOICE);
    expect(panel("next")).toContain(nextMeeting);
    expect(panel("next")).not.toContain("Room walkthrough");
    expectDay();
    expect(dayNotify).toHaveBeenCalledTimes(1);
    expect(wallNotify).not.toHaveBeenCalled();
    expect(dayNotify.mock.calls[0]?.[0].key).toBe(URGENT.key);

    studioOnline = false;
    await advance();
    expect(source("studio")?.getAttribute("data-state")).toBe("unavailable");
    expect(source("studio")?.textContent).toBe("Studio unavailable");
    expect(panel("needs")).toContain("Some items may be missing.");
    expect(panel("needs")).not.toContain("Question equipment?");
    expect(panel("now")).toContain(LONG_CHOICE);
    expect(panel("next")).toContain(nextMeeting);

    const beforeOutage = wallCalls();
    const expectWallHidden = () => {
      expect(wall.querySelector("h1")?.textContent).toBe("Wall hidden");
      expect(wall.querySelector("section, [data-wall-source]")).toBeNull();
      expect(wallCalls()).toEqual(beforeOutage);
    };
    await click(button(wall, "Hide"));
    data = null;
    await advance();
    expectWallHidden();

    studioOnline = true;
    data = snapshot("invite", "catering", "Catering handoff", 3);
    await advance();
    expectWallHidden();

    await click(button(wall, "Reveal"));
    expect(panel("needs")).toContain("Question catering?");
    expect(panel("now")).toContain(FIRST_CHOICE);
    expect(panel("next")).toContain("Catering handoff");
    expect([...wall.querySelectorAll("[data-wall-source]")].map(node => node.getAttribute("data-state"))).toEqual(["ready", "ready", "ready"]);
    expectDay();
    expect(field()).toBe(originalField);
    expect(dayNotify).toHaveBeenCalledTimes(1);
    expect(wallNotify).not.toHaveBeenCalled();
    const reads = ["desk", "studio", "myDay"];
    expect(wallCalls().filter(name => name !== "liveWork" && name !== "placement")).toEqual(["contract", ...reads, ...reads, ...reads, ...reads]);
    expect(wallCalls().filter(name => name === "liveWork")).toHaveLength(4);
    expect(wallCalls().filter(name => name === "placement")).toHaveLength(4);
    expect(dayClient.calls.every(call => call.name === "contract" || reads.includes(call.name))).toBe(true);
  } finally {
    try {
      await act(async () => wallRoot.unmount());
      await day.cleanup();
    } finally {
      clock.restore();
    }
  }
});
