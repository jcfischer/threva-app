import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { Window as HappyWindow } from "happy-dom";
import { createMemoryClient, type MemoryClient, type ReplyOf } from "@desk/memory-client";
import type { LiveWorkSnapshot, LiveWorkRun } from "@desk/types";
import { App } from "../src/ui/app";
import { createI18n, I18nProvider, type Locale } from "../src/ui/i18n";
import { item, seededApp, view } from "./fixtures/desk";
import { mountDom, type MountedDom } from "./fixtures/dom";
import { fakeClock } from "./fixtures/wall-clock";
import { decisionSnapshot, readyEmptySnapshot, uncoveredSnapshot } from "./fixtures/wall-live-work";

let dom: MountedDom;
let client: MemoryClient;
let clock: ReturnType<typeof fakeClock>;
const panel = (selector: string) => dom.container.querySelector<HTMLElement>(selector)!;
const spotlight = () => panel(".live-spotlight").textContent;
const click = async (selector: string) => { await act(async () => panel(selector).click()); };
const seed = (data: LiveWorkSnapshot) => { client.seed("liveWork", { ok: true, data }); };
const refresh = async (data: LiveWorkSnapshot) => {
  seed(data);
  await act(async () => clock.advance(15_000));
};
const render = async (locale: Locale = "en") => {
  await act(async () => dom.root.render(<I18nProvider value={createI18n(locale)}><App client={client} /></I18nProvider>));
};
const [lead, child, wait, dormant, completed] = decisionSnapshot.runs;

beforeEach(() => {
  dom = mountDom();
  (window as unknown as HappyWindow).happyDOM.setURL("http://localhost/?view=wall");
  clock = fakeClock(Date.now());
  client = createMemoryClient();
  seededApp(client, { desk: view({ items: [item({ key: "sample", title: "Original card", kind: "decision" })] }) });
  seed(decisionSnapshot);
});

afterEach(async () => {
  clock.restore();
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

test("Needs you keeps card links, deduplicates exact entry and item keys, and shows unmatched principal waits inline", async () => {
  const waiting = (overrides: Partial<Extract<LiveWorkRun, { state: "waiting" }>>): LiveWorkRun => ({
    ...wait, state: "waiting", waitingOn: "principal", ...overrides,
  });
  seed({ ...readyEmptySnapshot, runs: [
    waiting({ id: "entry", attentionKey: "i:sample" }),
    waiting({ id: "raw", attentionKey: "sample" }),
    waiting({ id: "other", waitingOn: "other", attentionKey: undefined }),
    waiting({ id: "near", attentionKey: "sample2", activity: "Review options" }),
    waiting({ id: "duplicate", attentionKey: "sample2" }),
    waiting({ id: "unkeyed", attentionKey: undefined }),
  ] });
  await render();
  expect(panel(".wall-attention a").textContent).toBe("Original card");
  expect(panel(".wall-attention a").getAttribute("href")).toContain("key=i%3Asample");
  expect(dom.container.querySelectorAll(".wall-attention details")).toHaveLength(2);
  expect(panel(".wall-attention details").textContent).toContain("Review options");
  expect(panel(".wall-attention").querySelectorAll("a")).toHaveLength(1);
});

test("pin follows its opaque ID through dormancy, completion, disappearance, hide and reveal until unpinned", async () => {
  await render();
  await click('[aria-label="Pin Check sizing"]');
  expect(window.localStorage.length).toBe(1);
  expect(window.localStorage.getItem("threva.wall.pin")).toBe("beta");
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
  expect(spotlight()).toContain("Check sizing");
  await click(".live-spotlight button");
  expect(window.localStorage.length).toBe(0);
  expect(spotlight()).toContain("Review layout");
});

test("older stacks leave existing cards accessible, with idle distinct from missing coverage", async () => {
  client.seed("liveWork", { ok: false, message: null, status: 404 });
  await render("de");
  expect(panel(".wall-live").textContent).toContain("Nicht verfügbar");
  expect(panel(".wall-attention a").textContent).toBe("Original card");
  await refresh(readyEmptySnapshot);
  expect(dom.container.querySelectorAll('.live-coverage [data-state="idle"]')).toHaveLength(5);
  await refresh(uncoveredSnapshot);
  expect(dom.container.querySelectorAll('.live-coverage [data-state="unavailable"]')).toHaveLength(5);
  expect(panel(".wall-live").textContent).not.toContain("Inaktiv");
});

test("hiding aborts a pending snapshot and ignores late results", async () => {
  const pending = Promise.withResolvers<ReplyOf<"liveWork">>();
  let signal: AbortSignal | undefined;
  client.seed("liveWork", current => { signal = current; return pending.promise; });
  await render();
  expect(panel(".wall-live").textContent).toContain("Checking");
  await click(".wall-fullscreen button");
  expect(signal?.aborted).toBe(true);
  await act(async () => {
    pending.resolve({ ok: true, data: decisionSnapshot });
    clock.advance(30_000);
  });
  expect(client.calls.filter(call => call.name === "liveWork")).toHaveLength(1);
  expect(dom.container.textContent).not.toContain("Review layout");
});

test("Needs you reports partial coverage when only a live principal wait is available", async () => {
  const offline = { ok: false, status: 503, message: null } as const;
  client.seed("desk", offline);
  client.seed("studio", offline);
  await render();
  expect(panel(".wall-attention summary").textContent).toBe("Choose a layout");
  expect(panel('[aria-labelledby="wall-needs"] .wall-panel-note').getAttribute("data-state")).toBe("partial");
});

for (const locale of ["en", "de"] as const) {
  test(`Needs you limits its empty message to checked sources while Live work loads, fails and recovers (${locale})`, async () => {
    const { t } = createI18n(locale);
    const needs = () => panel('[aria-labelledby="wall-needs"]').textContent;
    seededApp(client);
    const pending = Promise.withResolvers<ReplyOf<"liveWork">>();
    client.seed("liveWork", () => pending.promise);
    await render(locale);
    expect(needs()).toContain(t("wall.attention.checking"));
    await act(async () => { pending.resolve({ ok: true, data: decisionSnapshot }); });
    expect(needs()).toContain("Choose a layout");
    client.seed("liveWork", { ok: false, message: null, status: 503 });
    await act(async () => clock.advance(15_000));
    expect(needs()).not.toContain("Choose a layout");
    expect(needs()).not.toContain(t("wall.attention.empty"));
    expect(needs()).toContain(t("wall.attention.deskEmpty"));
    await refresh({ ...readyEmptySnapshot, sources: decisionSnapshot.sources });
    expect(needs()).toContain(t("wall.attention.deskEmpty"));
    await refresh(readyEmptySnapshot);
    expect(needs()).toContain(t("wall.attention.empty"));
  });
}
