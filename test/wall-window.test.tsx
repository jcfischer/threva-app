import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { act } from "react";
import type { Window as HappyWindow } from "happy-dom";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import { Wall } from "../src/ui/wall/view";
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
  Object.defineProperty(window, "fetch", { value: async () => Response.json({ origin: "http://wall-8888.localhost:8888", displays: [] }, { headers: { "X-Desk-Api-Version": "2.6.0" } }) });
  await open(client, "http://localhost:8790/?view=ordinary");
  expect(heading()).toBe("Threva");
  expect(button("Day")?.getAttribute("aria-pressed")).toBe("true");
  expect(frontCard()).toBe("First signal");
  await click(button("Second signal")!);
  expect(frontCard()).toBe("Second signal");

  const field = dom.container.querySelector<HTMLInputElement>(".bar1 input")!;
  await inputText(field, "A private draft");
  const link = [...dom.container.querySelectorAll("a")].find(node => node.textContent === "Open Wall")!;
  expect(link.href).toBe("http://wall-8888.localhost:8888/");
  expect(link.target).toBe("_blank");
  expect(link.relList.contains("noopener")).toBe(true);
  document.addEventListener("click", event => event.preventDefault(), { once: true });
  await click(link);
  expect(window.location.search).toBe("?view=ordinary");
  expect(frontCard()).toBe("Second signal");
  expect(dom.container.querySelector<HTMLInputElement>(".bar1 input")?.value).toBe("A private draft");
});

test("the old bookmark never starts Day, the display registry or the notifier", async () => {
  const client = createMemoryClient();
  const fetch = mock(async () => new Response());
  Object.defineProperty(window, "fetch", { value: fetch });
  for (const url of [wallUrl, wallUrl + "&view=day", wallUrl.replace("=wall", "=day&view=wall")]) {
    await open(client, url);
    expect(heading()).toBe("Wall");
    expect(dom.container.textContent).toContain(t("wall.dedicated"));
    expect(dom.container.querySelector("input, textarea, a")).toBeNull();
  }
  expect(client.calls).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
});

test("a missing or unsafe display directory disables the link with upgrade guidance", async () => {
  const client = createMemoryClient();
  seededApp(client);
  Object.defineProperty(window, "fetch", { value: async () => Response.json({ origin: "https://example.com", displays: [] }, { headers: { "X-Desk-Api-Version": "2.6.0" } }) });
  await open(client, "http://localhost:8790/");
  expect(button("Open Wall")?.disabled).toBe(true);
  expect(dom.container.textContent).toContain(t("wall.directory.unavailable"));
  expect(dom.container.querySelector("a.open-wall")).toBeNull();
});

test("a failed directory lookup retries on demand without replacing the Day draft", async () => {
  const client = createMemoryClient();
  seededApp(client);
  const replies = [new Response(null, { status: 503 }), new Response(null, { status: 404 })];
  const fetch = mock(async () => replies.shift() ?? Response.json({
    origin: "http://wall-8888.localhost:8888", displays: [],
  }, { headers: { "X-Desk-Api-Version": "2.6.0" } }));
  Object.defineProperty(window, "fetch", { value: fetch });
  await open(client, "http://localhost:8790/");
  const draft = dom.container.querySelector<HTMLInputElement>(".bar1 input")!;
  await inputText(draft, "Keep this draft");
  for (let i = 0; i < 2; i++) {
    expect(button("Open Wall")?.disabled).toBe(true);
    expect(dom.container.textContent).toContain(t("wall.directory.unavailable"));
    await click(button(t("wall.directory.retry"))!);
  }
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(dom.container.querySelector<HTMLAnchorElement>("a.open-wall")?.href).toBe("http://wall-8888.localhost:8888/");
  expect(dom.container.querySelector(".bar1 input")).toBe(draft);
  expect(draft.value).toBe("Keep this draft");
});

const display = async () => { await act(async () => dom.root.render(<Wall />)); };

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
  const request = mock(async function (this: Element) { change(this); });
  const change = fullscreenBrowser(request);
  await display();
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
  Object.defineProperty(window.Element.prototype, "requestFullscreen", { configurable: true, value: undefined });
  await display();
  expect(button("Fullscreen")?.disabled).toBe(true);
  expect(heading()).toBe("Wall");
  expect(dom.container.querySelector("time")?.textContent).toBeTruthy();
});

test("Wall stays usable if the browser denies fullscreen", async () => {
  const request = mock(async () => { throw new Error("Denied by the browser"); });
  fullscreenBrowser(request);
  await display();
  await click(button("Fullscreen")!);
  expect(request).toHaveBeenCalledTimes(1);
  expect(document.fullscreenElement).toBeNull();
  expect(dom.container.textContent).toContain("Fullscreen is unavailable.");
  expect(button("Fullscreen")?.disabled).toBe(false);
  expect(heading()).toBe("Wall");
});
