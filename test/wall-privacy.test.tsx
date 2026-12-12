import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { Window as HappyWindow } from "happy-dom";
import { createMemoryClient } from "@desk/memory-client";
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
const open = async () => {
  await act(async () => dom.root.render(<Wall />));
};

function expectCurtain() {
  expect([...dom.container.querySelectorAll("h1, button")].map(node => node.textContent)).toEqual([
    t("wall.privacy.hidden"), t("wall.privacy.reveal"),
  ]);
  expect(dom.container.querySelector("header, section, time, [role=alert]")).toBeNull();
  expect(document.title).toBe(t("wall.privacy.hidden"));
}

test("Wall's shortcut removes all content, moves focus, and keeps the fullscreen root", async () => {
  await open();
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

test("a remounted Wall stays hidden until explicitly revealed", async () => {
  await open();
  await key();
  await act(async () => dom.root.render(null));
  await open();
  expectCurtain();
  await click(button(t("wall.privacy.reveal")));
  expect(dom.container.querySelector("header")).toBeTruthy();
});

test("Wall hides without storage and holds that state during startup changes", async () => {
  Object.defineProperty(window, "sessionStorage", {
    configurable: true,
    get: () => { throw new Error("Storage denied"); },
  });
  await open();
  expectCurtain();
  await click(button(t("wall.privacy.reveal")));
  expect(dom.container.textContent).toContain(t("wall.privacy.storage"));
  await key();
  expectCurtain();
});

test("Reveal warns when the browser cannot forget the hidden preference", async () => {
  await open();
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
  await act(async () => dom.root.render(<App client={client} />));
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
