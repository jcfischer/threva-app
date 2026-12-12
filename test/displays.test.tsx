import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { approveDisplay, readDisplays, type Display } from "@desk/displays";
import { pairDisplay } from "@desk/wall-pair";
import { DisplaySettings } from "../src/ui/settings/displays";
import { PairDisplay } from "../src/ui/wall/pair";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { mountDom, type MountedDom } from "./fixtures/dom";

const origin = "http://wall-8768.localhost:8768";
const challenge = "a".repeat(22);
const display: Display = {
  displayId: "lobby", name: "Lobby", configured: 1, status: "active", current: "office",
  ceiling: "office", audience: "public", expires: Date.now() + 60_000,
};
const reply = (data: unknown) => Response.json(data, { headers: { "X-Desk-Api-Version": "2.6.0" } });
const displays = "/api/desk/wall/v1/displays";
let dom: MountedDom;
let calls: { path: string; init: RequestInit }[];
let respond: () => Response;
function bodyOf(init: RequestInit) {
  if (typeof init.body !== "string") throw new Error("Expected a JSON request");
  return JSON.parse(init.body);
}

function navigate(url: string) {
  (window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM.setURL(url);
}

beforeEach(() => {
  dom = mountDom();
  navigate("http://127.0.0.1:8767");
  calls = [];
  respond = () => reply({ origin, displays: [display] });
  Object.defineProperty(window, "fetch", { value: async (input: string, init: RequestInit = {}) => {
    calls.push({ path: input, init });
    return respond();
  } });
});
afterEach(async () => { await dom.cleanup(); });

async function press(text: string) {
  const button = Array.from(dom.container.querySelectorAll("button")).find(b => b.textContent === text);
  if (!button) throw new Error("Missing button " + text);
  await act(async () => { button.click(); });
}

test("Day refuses unsafe origins, malformed profiles and display-only exchanges", async () => {
  for (const unsafe of [origin + "/extra", origin + "#fragment", "https://example.test", "http://wall-8768.localhost:8888"]) {
    respond = () => reply({ origin: unsafe, displays: [] });
    expect(await readDisplays()).toBeNull();
  }
  respond = () => reply({ origin, displays: [{ ...display, current: "personal" }] });
  expect(await readDisplays()).toBeNull();
  respond = () => reply({ origin, displays: [display, display] });
  expect(await readDisplays()).toBeNull();
  expect(await pairDisplay(challenge)).toBe(false);
  expect(await approveDisplay({ op: "rotate", displayId: "lobby" }, "")).toBeNull();
  expect(calls.every(call => call.path === displays && call.init.method === "GET")).toBe(true);
});

test("configured screens stay intact, choices stop at the ceiling and each change needs a fresh code", async () => {
  await act(async () => { dom.root.render(<DisplaySettings />); });
  expect(calls).toHaveLength(0);
  await press("Manage displays");
  const link = dom.container.querySelector("a")!;
  expect(link.getAttribute("href")).toBe(origin);
  expect(link.rel).toBe("noopener noreferrer");
  expect(dom.container.textContent).toContain("Set in Cortex configuration");
  expect(Array.from(dom.container.querySelectorAll("fieldset option")).map(o => o.textContent)).toEqual(["Public", "Office"]);
  await press("Issue pairing code");
  expect(calls).toHaveLength(1);
  const otp = dom.container.querySelector<HTMLInputElement>("input")!;
  otp.value = "123456";
  respond = () => calls.at(-1)?.init.method === "POST"
    ? reply({ challenge, deadline: Date.now() + 60_000 }) : reply({ origin, displays: [display] });
  await press("Confirm change");
  expect(otp.value).toBe("");
  const write = calls[1];
  expect(write.path).toBe(displays);
  expect(write.init.redirect).toBe("error");
  expect(write.init.cache).toBe("no-store");
  expect(new Headers(write.init.headers).get("X-Cortex-Step-Up-Otp")).toBe("123456");
  expect(bodyOf(write.init)).toEqual({ op: "rotate", displayId: "lobby" });
  expect(dom.container.querySelector("code")?.textContent).toBe(challenge);
  await press("Hide code and refresh");
  expect(dom.container.textContent).not.toContain(challenge);
  await press("Revoke access");
  const fresh = dom.container.querySelector<HTMLInputElement>("input")!;
  expect(fresh.value).toBe("");
  fresh.value = "654321";
  respond = () => new Response(challenge, { status: 403 });
  await press("Confirm change");
  expect(dom.container.textContent).not.toContain(challenge);
  expect(dom.container.querySelector("[role=alert]")).not.toBeNull();
  expect(bodyOf(calls.filter(c => c.init.method === "POST")[1].init)).toEqual({ op: "revoke", displayId: "lobby" });
});

test("isolated German pairing rejects replay and never sends personal authorization", async () => {
  navigate(origin);
  expect(await readDisplays()).toBeNull();
  expect(await approveDisplay({ op: "revoke", displayId: "lobby" }, "123456")).toBeNull();
  expect(calls).toHaveLength(0);
  let paired = 0;
  await act(async () => {
    dom.root.render(<I18nProvider value={createI18n("de")}><PairDisplay onPaired={() => { paired++; }} /></I18nProvider>);
  });
  const input = dom.container.querySelector("input")!;
  input.value = challenge;
  respond = () => new Response(challenge, { status: 403 });
  await press("Bildschirm koppeln");
  expect(paired).toBe(0);
  expect(input.value).toBe("");
  expect(dom.container.textContent).toContain("Kopplung fehlgeschlagen");
  expect(dom.container.textContent).not.toContain(challenge);
  input.value = "b".repeat(22);
  respond = () => new Response(null, { status: 204 });
  await press("Bildschirm koppeln");
  expect(paired).toBe(1);
  expect(calls).toHaveLength(2);
  for (const call of calls) {
    expect(call.path).toBe("/api/desk/wall/v1/pair");
    expect(call.init.mode).toBe("same-origin");
    expect(call.init.redirect).toBe("error");
    expect(new Headers(call.init.headers).has("X-Cortex-Step-Up-Otp")).toBe(false);
  }
  expect(bodyOf(calls[0].init)).toEqual({ challenge });
  expect(window.localStorage.length).toBe(0);
  expect(window.sessionStorage.length).toBe(0);
});
