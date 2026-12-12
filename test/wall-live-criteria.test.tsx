import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { Window as HappyWindow } from "happy-dom";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import { liveWorkResult } from "@desk/live-work";
import type { LiveWorkSnapshot } from "@desk/types";
import { App } from "../src/ui/app";
import { createI18n, I18nProvider, type Locale } from "../src/ui/i18n";
import { seededApp } from "./fixtures/desk";
import { mountDom, type MountedDom } from "./fixtures/dom";
import { fakeClock } from "./fixtures/wall-clock";
import { criteriaSnapshot, decisionSnapshot } from "./fixtures/wall-live-work";

let dom: MountedDom;
let client: MemoryClient;
let clock: ReturnType<typeof fakeClock>;
const [parent, child, failed] = criteriaSnapshot.runs;
const find = (selector: string) => dom.container.querySelector<HTMLElement>(selector)!;
const click = async (selector: string) => { await act(async () => find(selector).click()); };
const seed = (data: LiveWorkSnapshot) => { client.seed("liveWork", { ok: true, data }); };
const render = async (locale: Locale = "en") => {
  await act(async () => dom.root.render(<I18nProvider value={createI18n(locale)}><App client={client} /></I18nProvider>));
};
const detail = async (value: string) => {
  const select = find(".wall-live header select") as HTMLSelectElement;
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
};
const parentBar = ".live-spotlight > .live-progress [role=progressbar]";
const toggle = ".live-criteria-toggle";
const navigate = ".wall-live header button";
const privateContent = /Browser test passed|Legacy layout|Child fits|Fits both displays|Contrast too low|github.com/;

beforeEach(() => {
  dom = mountDom();
  (window as unknown as HappyWindow).happyDOM.setURL("http://localhost/?view=wall");
  clock = fakeClock(Date.now());
  client = createMemoryClient();
  seededApp(client);
  seed(criteriaSnapshot);
});

afterEach(async () => {
  clock.restore();
  await dom.cleanup();
});

test("the parent owns four criteria and its child owns one, with separate segments and accessible counts", async () => {
  await render();
  const bar = find(parentBar);
  expect(bar.getAttribute("aria-valuenow")).toBe("1");
  expect(bar.getAttribute("aria-valuemax")).toBe("4");
  expect(bar.getAttribute("aria-valuetext")).toBe("1 of 4 passed, 1 pending, 1 deferred, 1 dropped");
  expect([...bar.querySelectorAll(".live-segments span")].map(segment => segment.getAttribute("data-criterion")))
    .toEqual(["passed", "pending", "deferred", "dropped"]);
  expect(find(".live-breakdown [role=progressbar]").getAttribute("aria-valuetext")).toBe("1 of 1 passed");
  expect(dom.container.innerHTML).not.toMatch(privateContent);
  await click(toggle);
  expect(find(".live-criteria").textContent).toContain("Browser test passed");
  expect(find(".live-criteria a")).toBeNull();
  expect(dom.container.innerHTML).not.toContain("Child fits");
  await click(toggle);
  expect(dom.container.innerHTML).not.toMatch(privateContent);
  await click(".live-breakdown " + toggle);
  expect(find(".live-criteria").textContent).toContain("Fits both displays");
  await click('[aria-label="Pin Check sizing"]');
  expect(dom.container.innerHTML).not.toMatch(privateContent);
});

test("an unmeasured parent keeps phase and activity above its child's progress in both views", async () => {
  seed({ ...criteriaSnapshot, runs: [{ ...parent, criteria: [], activity: "Checking layout" }, child] });
  await render();
  expect(find(parentBar)).toBeNull();
  expect(find(".live-spotlight").textContent).toContain("Verify");
  expect(find(".live-spotlight").textContent).toContain("Checking layout");
  expect(find(".live-spotlight").textContent).not.toContain("%");
  expect(find(".live-breakdown").textContent).toContain("1 of 1 passed");
  await click(navigate);
  await click(".live-inspect");
  expect(find(".live-tree").textContent).toContain("Checking layout");
  expect(find(".live-tree .live-tree").textContent).toContain("1 of 1 passed");
  expect(dom.container.querySelectorAll("[role=progressbar]")).toHaveLength(1);
  await click(toggle);
  expect(find(".live-criteria").textContent).toContain("Child fits");
  await click(".live-inspect");
  expect(dom.container.innerHTML).not.toMatch(privateContent);
});

test("failed evidence opens separately, Rich to Operational and Minimal clear all expanded evidence", async () => {
  await render();
  await click(navigate);
  const row = ".live-tree:last-child > li:last-child ";
  expect(find(row + "[role=progressbar]").getAttribute("aria-valuetext")).toBe("0 of 1 passed, 1 failed");
  await detail("rich");
  await click(row + toggle);
  const link = find(".live-criteria a") as HTMLAnchorElement;
  expect(link.href).toBe("https://github.com/example/demo/issues/1");
  expect(link.target).toBe("_blank");
  expect(link.rel).toBe("noopener noreferrer");
  await detail("operational");
  expect(dom.container.innerHTML).not.toMatch(privateContent);
  await click(row + toggle);
  expect(find(".live-criteria").textContent).toContain("Contrast too low");
  await detail("minimal");
  await click(".live-inspect");
  expect(find(toggle)).toBeNull();
  expect(dom.container.innerHTML).not.toMatch(privateContent);
  expect(find(".live-tree").textContent).toContain("1 of 4 passed");
  await click(navigate);
  expect(find(toggle)).toBeNull();
  expect(dom.container.innerHTML).not.toMatch(privateContent);
  await detail("operational");
  expect(dom.container.innerHTML).not.toMatch(privateContent);
});

test("source loss and hide remove released content and recovery requires another expansion", async () => {
  await render("de");
  expect(find(parentBar).textContent).toContain("1 von 4 bestanden");
  await click(toggle);
  const unavailable: LiveWorkSnapshot = {
    ...criteriaSnapshot,
    sources: criteriaSnapshot.sources.map(row => row.source === "codex" ? { ...row, state: "unavailable" } : row),
    runs: [{ ...decisionSnapshot.runs[3], source: parent.source, id: parent.id, criteria: parent.criteria }, child, failed],
    spotlightRunId: null,
  };
  await click('.live-spotlight .btn');
  seed(unavailable);
  await act(async () => clock.advance(15_000));
  expect(dom.container.innerHTML).not.toMatch(privateContent);
  expect(find(".live-spotlight > .live-progress button")).toBeNull();
  expect(find(parentBar).getAttribute("aria-valuemax")).toBe("4");
  seed(decisionSnapshot);
  await act(async () => clock.advance(15_000));
  expect(dom.container.innerHTML).not.toMatch(privateContent);
  await click(toggle);
  expect(find(".live-criteria").textContent).toContain("Browser test passed");
  await act(async () => window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "p" })));
  expect(dom.container.innerHTML).not.toMatch(privateContent);
  await click(".wall-curtain button");
  expect(find(toggle).getAttribute("aria-expanded")).toBe("false");
  expect(dom.container.innerHTML).not.toMatch(privateContent);
});

test("the client rejects evidence targets that can normalize to unapproved paths", () => {
  for (const segment of [".", "..", "%2e", ".%2e", "repo/.."]) {
    const href = `https://github.com/example/${segment}/pull/1`;
    const criteria = [{ id: "a", label: "Test", state: "passed", evidence: { summary: "Result", href } }];
    const data = { ...criteriaSnapshot, runs: [{ ...parent, criteria }] };
    expect(liveWorkResult({ ok: true, data }).ok).toBe(false);
  }
});

test("run details toggle independently of criteria, while closing the containing group clears evidence", async () => {
  await render();
  await click(navigate);
  await click(toggle);
  for (const expanded of ["true", "false"]) {
    await click(".live-inspect");
    expect(find(".live-inspect").getAttribute("aria-expanded")).toBe(expanded);
    expect(find(toggle).getAttribute("aria-expanded")).toBe("true");
    expect(find(".live-criteria").textContent).toContain("Browser test passed");
  }
  await click(".live-group > summary");
  expect(dom.container.innerHTML).not.toMatch(privateContent);
  await click(".live-group > summary");
  expect(find(toggle).getAttribute("aria-expanded")).toBe("false");
});
