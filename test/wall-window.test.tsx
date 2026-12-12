import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { act } from "react";
import type { Window as HappyWindow } from "happy-dom";
import { createMemoryClient, type MemoryClient, type ReplyOf } from "@desk/memory-client";
import { App } from "../src/ui/app";
import { createI18n } from "../src/ui/i18n";
import type { Notifier } from "../src/ui/queue/notifier";
import { item, seededApp, view } from "./fixtures/desk";
import { inputText, mountDom, type MountedDom } from "./fixtures/dom";

let dom: MountedDom;
let requestFullscreenDescriptor: PropertyDescriptor | undefined;
const t = createI18n("en").t;
const wallUrl = "http://localhost:8790/?view=wall";

beforeEach(() => {
  dom = mountDom();
  requestFullscreenDescriptor = Object.getOwnPropertyDescriptor(window.Element.prototype, "requestFullscreen");
});
afterEach(async () => {
  const prototype = window.Element.prototype;
  try {
    await dom.cleanup();
  } finally {
    if (requestFullscreenDescriptor) Object.defineProperty(prototype, "requestFullscreen", requestFullscreenDescriptor);
    else Reflect.deleteProperty(prototype, "requestFullscreen");
  }
});

const open = async (client: MemoryClient, url = wallUrl, notifier?: Notifier) => {
  const browser = window as unknown as HappyWindow;
  browser.happyDOM.setURL(url);
  await act(async () => dom.root.render(<App client={client} notifier={notifier} />));
};

const button = (label: string) => [...dom.container.querySelectorAll("button")].find(node => node.textContent === label);
const click = async (element: HTMLElement) => { await act(async () => element.click()); };
const heading = () => dom.container.querySelector("h1")?.textContent;
const frontCard = () => dom.container.querySelector(".cards .card .q")?.textContent;

test("Day opens Wall independently and keeps its selected card and draft", async () => {
  const client = createMemoryClient();
  seededApp(client, { desk: view({ items: [
    item({ kind: "sensor", key: "first", title: "First signal", score: 10 }),
    item({ kind: "sensor", key: "second", title: "Second signal" }),
  ] }) });
  await open(client, "http://localhost:8790/?view=ordinary");
  expect(heading()).toBe("Threva");
  expect(button("Day")?.getAttribute("aria-pressed")).toBe("true");
  expect(frontCard()).toBe("First signal");
  await click(button("Second signal")!);
  expect(frontCard()).toBe("Second signal");

  const field = dom.container.querySelector<HTMLInputElement>(".bar1 input")!;
  await inputText(field, "A private draft");
  const link = [...dom.container.querySelectorAll("a")].find(node => node.textContent === "Open Wall")!;
  expect(link.href).toBe(wallUrl);
  expect(link.target).toBe("_blank");
  expect(link.relList.contains("noopener")).toBe(true);
  document.addEventListener("click", event => event.preventDefault(), { once: true });
  await click(link);
  expect(window.location.search).toBe("?view=ordinary");
  expect(frontCard()).toBe("Second signal");
  expect(dom.container.querySelector<HTMLInputElement>(".bar1 input")?.value).toBe("A private draft");
});

test("direct navigation and another mount at the same URL stay in a read-only Wall", async () => {
  const client = createMemoryClient();
  seededApp(client, { desk: view({ items: [
    item({ kind: "mail", key: "urgent", title: "Synthetic urgent mail", interrupt: { delivery: "pending", reason: { code: "mail.vip", target: "ada@example.org" } } }),
  ] }) });
  const permission = mock(() => "granted" as const);
  const requestPermission = mock(async () => "granted" as const);
  const hidden = mock(() => true);
  const notify = mock(() => {});
  const focus = mock(() => {});
  const notifier = { permission, requestPermission, hidden, notify, focus };
  for (let load = 0; load < 2; load++) {
    await open(client, wallUrl, notifier);
    expect(heading()).toBe("Wall");
    expect(dom.container.querySelector("time")?.textContent).toBeTruthy();
    expect(dom.container.querySelector('[data-wall-source="desk"]')?.getAttribute("data-state")).toBe("ready");
    expect([...dom.container.querySelectorAll("h2")].map(node => node.textContent)).toEqual(["Needs you", "Now", "Coming up", "Live work"]);
    expect([...dom.container.querySelectorAll("button")].map(node => node.textContent)).toEqual(["Hide", "Fullscreen"]);
    expect(dom.container.querySelector("input, textarea, a")).toBeNull();
    await act(async () => dom.root.render(null));
  }
  expect(client.calls.map(call => call.name)).toEqual([
    "contract", "desk", "studio", "myDay", "liveWork", "placement", "contract", "desk", "studio", "myDay", "liveWork", "placement",
  ]);
  for (const method of Object.values(notifier)) expect(method).not.toHaveBeenCalled();
  expect(window.localStorage.length).toBe(0);
  expect(window.sessionStorage.length).toBe(0);
});

test("Wall shows the connection check and reports when Cortex cannot be reached", async () => {
  const client = createMemoryClient();
  const contract = Promise.withResolvers<ReplyOf<"contract">>();
  client.seed("contract", () => contract.promise);
  await open(client);
  const status = () => dom.container.querySelector('[role="status"]')?.textContent;
  expect(status()).toBe("Connecting to Cortex…");
  await act(async () => contract.resolve({ ok: false, message: null, status: 0 }));
  expect(status()).toBe("Cortex unavailable");
  expect(dom.container.querySelector("time")?.textContent).toBeTruthy();
  expect(client.calls.map(call => call.name)).toEqual(["contract"]);
});

test("Wall refuses an incompatible Cortex before loading work", async () => {
  const client = createMemoryClient();
  seededApp(client);
  client.seed("contract", { ok: true, data: { version: "1.15.0" } });
  await open(client);
  expect(dom.container.querySelector('[role="alert"]')?.textContent).toBe(t("startup.version", { built: "2", found: "1.15.0" }));
  expect(dom.container.querySelector("time, .wall-panel")).toBeNull();
  expect(client.calls.map(call => call.name)).toEqual(["contract"]);
});

function fullscreenBrowser(request: () => Promise<void>) {
  let active: Element | null = null;
  function change(element: Element | null) {
    active = element;
    document.dispatchEvent(new window.Event("fullscreenchange"));
  }
  Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => active });
  Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: true });
  Object.defineProperty(window.Element.prototype, "requestFullscreen", { configurable: true, value: request });
  Object.defineProperty(document, "exitFullscreen", { configurable: true, value: async () => change(null) });
  return change;
}

test("Wall requests fullscreen on click and follows the browser's Escape exit", async () => {
  const client = createMemoryClient();
  seededApp(client);
  const request = mock(async function (this: Element) { change(this); });
  const change = fullscreenBrowser(request);
  await open(client);
  expect(request).not.toHaveBeenCalled();
  await click(button("Fullscreen")!);
  expect(request).toHaveBeenCalledTimes(1);
  expect(document.fullscreenElement).toBeTruthy();
  expect(button("Exit fullscreen")).toBeTruthy();
  await act(async () => {
    window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
    change(null);
  });
  expect(document.fullscreenElement).toBeNull();
  expect(button("Fullscreen")).toBeTruthy();
  expect(heading()).toBe("Wall");
});

test("Wall stays usable if fullscreen is unsupported", async () => {
  const client = createMemoryClient();
  seededApp(client);
  Object.defineProperty(window.Element.prototype, "requestFullscreen", { configurable: true, value: undefined });
  await open(client);
  expect(button("Fullscreen")?.disabled).toBe(true);
  expect(heading()).toBe("Wall");
  expect(dom.container.querySelector("time")?.textContent).toBeTruthy();
});

test("Wall stays usable if the browser denies fullscreen", async () => {
  const client = createMemoryClient();
  seededApp(client);
  const request = mock(async () => { throw new Error("Denied by the browser"); });
  fullscreenBrowser(request);
  await open(client);
  await click(button("Fullscreen")!);
  expect(request).toHaveBeenCalledTimes(1);
  expect(document.fullscreenElement).toBeNull();
  expect(dom.container.textContent).toContain("Fullscreen is unavailable.");
  expect(button("Fullscreen")?.disabled).toBe(false);
  expect(heading()).toBe("Wall");
});
