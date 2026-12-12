import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { Window as HappyWindow } from "happy-dom";
import type { LiveWorkSnapshot } from "@desk/types";
import { Wall } from "../src/ui/wall/view";
import { feed, operational } from "./fixtures/wall-snapshot";
import { createI18n, I18nProvider, type Locale } from "../src/ui/i18n";
import { mountDom, type MountedDom } from "./fixtures/dom";
import { decisionSnapshot, readyEmptySnapshot, uncoveredSnapshot } from "./fixtures/wall-live-work";

let dom: MountedDom;
let client: ReturnType<typeof feed>;
const panel = (selector: string) => dom.container.querySelector<HTMLElement>(selector)!;
const spotlight = () => panel(".live-spotlight").textContent;
const click = async (selector: string) => { await act(async () => panel(selector).click()); };
const seed = (data: LiveWorkSnapshot) => { client.seed({ state: "ready", snapshot: operational(data) }); };
const refresh = async (data: LiveWorkSnapshot) => {
  seed(data);
  await act(async () => client.refresh());
};
const render = async (locale: Locale = "en") => {
  await act(async () => dom.root.render(<I18nProvider value={createI18n(locale)}><Wall watch={client.watch} /></I18nProvider>));
};
const [lead, child, wait, dormant, completed] = decisionSnapshot.runs;

beforeEach(() => {
  dom = mountDom();
  (window as unknown as HappyWindow).happyDOM.setURL("http://wall-8790.localhost:8790/");
  client = feed();
  seed(decisionSnapshot);
});

afterEach(async () => {
  await dom.cleanup();
});

test("Cortex chooses the spotlight and lane order, Operational shows released activity only", async () => {
  seed({ ...decisionSnapshot, spotlightRunId: child.id, runs: [
    completed, wait, { ...child, startedAt: 9_700_000, toolLabels: ["Rich label"], branch: "private",
      openSession: "/mc/?desk=conversation&conversation=00000000-1111-2222-3333-444444444444" },
    lead, dormant,
  ] });
  await render();
  expect(spotlight()).toContain("Check sizing");
  expect(spotlight()).toContain("Checking both display sizes");
  expect(spotlight()).toContain("5 min");
  expect(panel(".wall-live").innerHTML).not.toMatch(/Rich label|private|conversation=|Browser test passed|<a /);
  expect([...dom.container.querySelectorAll(".live-others summary")].map(node => node.textContent)).toEqual([
    "Completed · Succeeded Verify sample", "Waiting for you Choose a layout", "Working Review layout", "Dormant Prepare preview",
  ]);
  expect(panel(".live-coverage").textContent).toContain("Claude · Unavailable");
  expect(panel(".live-coverage").textContent).toContain("Codex · Ready");
});

test("pin follows its opaque ID through dormancy, completion, disappearance and clears on hide", async () => {
  await render();
  await click('[aria-label="Pin Check sizing"]');
  expect(window.localStorage.length).toBe(0);
  expect(window.localStorage.getItem("threva.wall.pin")).toBeNull();
  expect(spotlight()).toContain("Check sizing");
  await refresh({ ...decisionSnapshot, runs: [lead, { ...dormant, id: "beta" }] });
  expect(spotlight()).toContain("Dormant");
  await refresh({ ...decisionSnapshot, runs: [lead, { ...completed, id: "beta", state: "completed", endedAt: 9_520_000, outcome: "failed" }] });
  expect(spotlight()).toContain("Completed · Failed");
  await refresh({ ...decisionSnapshot, runs: [lead] });
  expect(spotlight()).toContain("Pinned session unavailable");
  expect(dom.container.textContent).not.toMatch(/Verify sample|Check sizing/);
  await act(async () => window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "p" })));
  expect(dom.container.querySelector("section")).toBeNull();
  seed(decisionSnapshot);
  await click(".wall-curtain button");
  expect(window.localStorage.length).toBe(0);
  expect(spotlight()).toContain("Review layout");
});

test("idle is distinct from missing live coverage", async () => {
  client.seed({ state: "ready", snapshot: operational(null) });
  await render("de");
  expect(panel(".wall-live").textContent).toContain("Nicht verfügbar");
  await refresh(readyEmptySnapshot);
  expect(dom.container.querySelectorAll('.live-coverage [data-state="idle"]')).toHaveLength(5);
  await refresh(uncoveredSnapshot);
  expect(dom.container.querySelectorAll('.live-coverage [data-state="unavailable"]')).toHaveLength(5);
  expect(panel(".wall-live").textContent).not.toContain("Inaktiv");
});
