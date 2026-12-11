import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { Window as HappyWindow } from "happy-dom";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import type { Startup } from "@desk/startup";
import { App } from "../src/ui/app";
import { createI18n } from "../src/ui/i18n";
import { Wall } from "../src/ui/wall/view";
import { item, seededApp, view } from "./fixtures/desk";
import { inputText, mountDom, type MountedDom } from "./fixtures/dom";

const t = createI18n("en").t;
const originalTitle = "Synthetic planning meeting";
let dom: MountedDom;

beforeEach(() => {
  dom = mountDom();
  const browser = window as unknown as HappyWindow;
  browser.happyDOM.setURL("http://localhost:8790/?view=wall");
  document.title = originalTitle;
});

afterEach(async () => { await dom.cleanup(); });

const button = (label: string) => [...dom.container.querySelectorAll("button")].find(node => node.textContent === label)!;
const click = async (element: HTMLElement) => { await act(async () => element.click()); };
const key = async (options: KeyboardEventInit = {}) => {
  await act(async () => window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "p", ...options })));
};
const open = async (client: MemoryClient) => {
  await act(async () => dom.root.render(<App client={client} />));
};

function expectCurtain() {
  expect([...dom.container.querySelectorAll("h1, button")].map(node => node.textContent)).toEqual([
    t("wall.privacy.hidden"), t("wall.privacy.reveal"),
  ]);
  expect(dom.container.querySelector("header, section, time, [role=alert]")).toBeNull();
  expect(document.title).toBe(t("wall.privacy.hidden"));
}

test("Wall's shortcut removes all content, moves focus, and keeps the fullscreen root", async () => {
  const client = createMemoryClient();
  seededApp(client);
  await open(client);
  const surface = dom.container.querySelector("main");
  const hide = button(t("wall.privacy.hide"));
  expect(hide.getAttribute("aria-keyshortcuts")).toBe("P");
  for (const options of [{ repeat: true }, { altKey: true }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) {
    await key(options);
    expect(dom.container.querySelector("header")).toBeTruthy();
  }

  let fullscreenElement: Element | null = surface;
  Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => fullscreenElement });
  await act(async () => document.dispatchEvent(new window.Event("fullscreenchange")));
  await key();
  expectCurtain();
  expect(document.activeElement).toBe(button(t("wall.privacy.reveal")));
  expect(dom.container.querySelector("main")).toBe(surface);
  expect(document.fullscreenElement).toBe(surface);
  fullscreenElement = null;
  await act(async () => document.dispatchEvent(new window.Event("fullscreenchange")));
  await key();
  expectCurtain();

  await click(button(t("wall.privacy.reveal")));
  expect(document.activeElement).toBe(button(t("wall.privacy.hide")));
  expect(dom.container.querySelector("header")).toBeTruthy();
  expect(document.title).toBe(originalTitle);
  await click(button(t("wall.privacy.hide")));
  expectCurtain();
});

test("a remounted Wall stays hidden through a failed startup and recovery", async () => {
  const online = createMemoryClient();
  seededApp(online);
  await open(online);
  await click(button(t("wall.privacy.hide")));
  await act(async () => dom.root.render(null));

  const offline = createMemoryClient();
  offline.seed("contract", { ok: false, message: null, status: 0 });
  await open(offline);
  expectCurtain();
  expect(document.activeElement).toBe(button(t("wall.privacy.reveal")));
  await open(online);
  expectCurtain();
  await click(button(t("wall.privacy.reveal")));
  expect(document.activeElement).toBe(button(t("wall.privacy.hide")));
  expect(dom.container.querySelector('[data-wall-source="desk"]')?.getAttribute("data-state")).toBe("ready");
  await act(async () => dom.root.render(null));
  await open(online);
  expect(dom.container.querySelector("header")).toBeTruthy();
});

test("Wall keeps the curtain up when startup refuses the API version", async () => {
  const client = createMemoryClient();
  seededApp(client);
  await open(client);
  await key();
  const incompatible = createMemoryClient();
  incompatible.seed("contract", { ok: true, data: { version: "1.15.0" } });
  await open(incompatible);
  expectCurtain();
  await click(button(t("wall.privacy.reveal")));
  expect(dom.container.querySelector("[role=alert]")?.textContent).toBe(t("startup.version", { built: "2", found: "1.15.0" }));
  expect(dom.container.querySelector("section")).toBeNull();
  expect(document.activeElement).toBe(button(t("wall.privacy.hide")));
});

test("Wall hides without storage and holds that state during startup changes", async () => {
  Object.defineProperty(window, "sessionStorage", {
    configurable: true,
    get: () => { throw new Error("Storage denied"); },
  });
  const client = createMemoryClient();
  seededApp(client);
  const render = async (startup: Startup) => {
    await act(async () => dom.root.render(<Wall client={client} startup={startup} />));
  };
  await render({ state: "checking" });
  expectCurtain();
  await click(button(t("wall.privacy.reveal")));
  expect(dom.container.querySelector("[role=status]")?.textContent).toBe(t("wall.connection.checking"));
  await key();
  expect(dom.container.querySelector("[role=status]")?.textContent).toBe(t("wall.privacy.storage"));
  await render({ state: "failed", message: "Synthetic connection failure" });
  expectCurtain();
  await render({ state: "ready" });
  expectCurtain();
  await click(button(t("wall.privacy.reveal")));
  expect(dom.container.querySelector('[data-wall-source="desk"]')?.getAttribute("data-state")).toBe("ready");
});

test("Reveal warns when the browser cannot forget the hidden preference", async () => {
  const client = createMemoryClient();
  seededApp(client);
  await open(client);
  await key();
  expectCurtain();
  Object.defineProperty(window, "sessionStorage", {
    configurable: true,
    value: { removeItem() { throw new Error("Storage denied"); } },
  });
  await click(button(t("wall.privacy.reveal")));
  expect(dom.container.querySelector("header")).toBeTruthy();
  expect(dom.container.textContent).toContain(t("wall.privacy.storage"));
});

test("typing p in Day leaves its card and draft intact", async () => {
  const browser = window as unknown as HappyWindow;
  browser.happyDOM.setURL("http://localhost:8790/");
  const client = createMemoryClient();
  seededApp(client, { desk: view({ items: [item({ kind: "sensor", key: "planning", title: originalTitle })] }) });
  await open(client);
  const field = dom.container.querySelector<HTMLInputElement>(".bar1 input")!;
  await inputText(field, "A draft");
  field.focus();
  const event = new window.KeyboardEvent("keydown", { key: "p", bubbles: true, cancelable: true });
  await act(async () => { field.dispatchEvent(event); });
  expect(event.defaultPrevented).toBe(false);
  expect(field.value).toBe("A draft");
  expect(document.activeElement).toBe(field);
  expect(dom.container.querySelector(".cards .card .q")?.textContent).toBe(originalTitle);
  expect(document.title).toBe(originalTitle);
  expect(window.sessionStorage.length).toBe(0);
});
