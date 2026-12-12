import { expect, test } from "bun:test";
import { act } from "react";
import { validWall } from "@desk/wall-snapshot";
import { portfolio } from "../src/ui/wall/portfolio";
import { Wall } from "../src/ui/wall/view";
import { mountDom } from "./fixtures/dom";
import { feed, operational } from "./fixtures/wall-snapshot";
import { serviceWall } from "./fixtures/wall-strategy";

function selectMode(root: HTMLElement, mode: string) {
  return act(async () => {
    const control = root.querySelector<HTMLSelectElement>(".portfolio-tools select")!;
    control.value = mode;
    control.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
}

function example() {
  const sample = serviceWall();
  sample.operational = structuredClone(operational().operational);
  const live = sample.operational.liveWork!;
  for (const run of live.runs) delete run.projectId;
  live.runs[0].projectId = "p1";
  live.runs[2].project = "Service desk";
  const strategy = sample.strategy!;
  strategy.work.push({ kind: "run", id: "beta", projects: ["p1"], title: "Check sizing" });
  strategy.totals.work = 1;
  strategy.rollups.forEach(row => { if (row.id !== "p2") row.work = 1; });
  expect(validWall(sample, {}, sample.observedAt)).toBe(true);
  return sample;
}

test("filter follows explicit paths in each direction without expanding siblings or matching session names", () => {
  const sample = example();
  const ids = (id?: string) => portfolio(sample, id)?.records.map(row => row.id);
  expect(ids()).toEqual(["m1", "g1", "g2", "p1", "p2"]);
  expect(ids("g2")).toEqual(["m1", "g2", "p1"]);
  expect(ids("p1")).toEqual(["m1", "g1", "g2", "p1"]);
  expect(ids("p2")).toEqual(["p2"]);
  expect(portfolio(sample, "m1")?.runs?.map(run => run.id)).toEqual(["beta"]);
  expect(portfolio(sample, "p2")?.runs).toEqual([]);
  sample.panels = sample.panels.filter(panel => panel.id !== "goals");
  expect(ids("m1")).toEqual(["m1"]);
  expect(portfolio(sample, "m1")?.runs).toEqual([]);
});

test("keyboard selection, overlapping paths, graph expansion, updates, P and denial share a single current projection", async () => {
  const dom = mountDom();
  const source = feed();
  const sample = example();
  const root = dom.container;
  const select = () => root.querySelector<HTMLSelectElement>(".portfolio-tools select")!;
  const nodes = () => Array.from(root.querySelectorAll(".portfolio-title,.portfolio-node strong"), node => node.textContent).sort();
  const press = (selector: string) => act(async () => root.querySelector<HTMLElement>(selector)!.click());
  const expected = ["Build trust", "Improve service", "Reduce response time", "Service desk"];
  try {
    source.seed({ state: "ready", snapshot: sample });
    await act(async () => dom.root.render(<Wall watch={source.watch} />));
    expect(select().value).toBe("panels");
    expect(nodes()).toContain("Field study");
    await press(".portfolio-title");
    expect(nodes()).toEqual(expected);
    await selectMode(root, "hierarchy");
    expect(document.activeElement).toBe(select());
    expect(nodes()).toEqual(expected);
    expect(root.querySelectorAll(".portfolio-tree ul ul ul button")).toHaveLength(1);
    await selectMode(root, "graph");
    expect(nodes()).toEqual(expected);
    expect(root.querySelectorAll("svg path")).toHaveLength(3);
    await press(".portfolio-view header button[aria-pressed]");
    expect(root.querySelectorAll("svg path[stroke-dasharray]")).toHaveLength(1);
    expect(root.querySelectorAll(".portfolio-sessions summary")).toHaveLength(1);
    root.querySelector<HTMLElement>(".portfolio-sessions summary")!.focus();
    await press(".portfolio-sessions summary");
    const next = serviceWall();
    next.strategy!.links = next.strategy!.links.filter(row => row.primary);
    next.strategy!.rollups.find(row => row.id === "g2")!.projects = 0;
    source.seed({ state: "ready", snapshot: next });
    await act(async () => source.refresh());
    expect(document.activeElement).toBe(select());
    expect(root.innerHTML).not.toContain("Check sizing");
    expect(root.querySelector("svg path[stroke-dasharray]")).toBeNull();
    expect(nodes()).toEqual(expected);
    await act(async () => select().dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(nodes()).toContain("Field study");
    await press(".portfolio-node");
    await act(async () => window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "p" })));
    expect(root.innerHTML).not.toContain("Improve service");
    await press(".wall-curtain button");
    expect(select().value).toBe("panels");
    expect(nodes()).toContain("Field study");
    await selectMode(root, "graph");
    source.seed({ state: "denied" });
    await act(async () => source.refresh());
    expect(nodes()).toEqual([]);
    expect(root.innerHTML).not.toContain("Improve service");
  } finally {
    await dom.cleanup();
  }
});

test("Public downgrade replaces open details with only published records and no sessions", async () => {
  const dom = mountDom();
  const source = feed();
  try {
    source.seed({ state: "ready", snapshot: example() });
    await act(async () => dom.root.render(<Wall watch={source.watch} />));
    await act(async () => dom.container.querySelector<HTMLElement>(".portfolio-title")!.click());
    const sample = serviceWall();
    sample.audience = "public";
    sample.operational.coverage = { desk: "withheld", myDay: "withheld", calendar: "withheld", studio: "withheld", live: "withheld", placement: "withheld" };
    const strategy = sample.strategy!;
    strategy.records = strategy.records.filter(row => row.id === "p2");
    strategy.rollups = strategy.rollups.filter(row => row.id === "p2");
    strategy.totals = { mission: 0, project: 1, goal: 0, work: 0 };
    strategy.links = [];
    strategy.rules = [];
    strategy.measurements = [];
    strategy.exceptions = [];
    expect(validWall(sample, {}, sample.observedAt)).toBe(true);
    source.seed({ state: "ready", snapshot: sample });
    await act(async () => source.refresh());
    await act(async () => dom.container.querySelector<HTMLElement>(".portfolio-title")!.click());
    expect(dom.container.textContent).toContain("Field study");
    expect(dom.container.innerHTML).not.toContain("Improve service");
    expect(dom.container.querySelector(".portfolio-sessions")).toBeNull();
  } finally {
    await dom.cleanup();
  }
});

test("a direct primary mission link survives alongside the goal path, with one project and one filtered Live work slot", async () => {
  const dom = mountDom();
  const sample = example();
  const source = feed();
  sample.panels[3].id = "live-work";
  sample.strategy!.links.unshift({ from: "p1", to: "m1", primary: true, origin: "confirmed" });
  expect(validWall(sample, {}, sample.observedAt)).toBe(true);
  source.seed({ state: "ready", snapshot: sample });
  const root = dom.container;
  try {
    await act(async () => dom.root.render(<Wall watch={source.watch} />));
    await act(async () => root.querySelector<HTMLElement>(".portfolio-title")!.click());
    expect(root.querySelectorAll(".portfolio-sessions")).toHaveLength(1);
    expect(root.querySelectorAll('[data-panel="live-work"] summary')).toHaveLength(1);
    await selectMode(root, "hierarchy");
    expect(root.querySelectorAll(".portfolio-node")).toHaveLength(4);
    expect(root.querySelector(".portfolio-tree ul ul ul strong")?.textContent).toBe("Service desk");
    expect(root.querySelectorAll(".portfolio-links p")).toHaveLength(4);
    await selectMode(root, "graph");
    expect(root.querySelectorAll(".portfolio-node")).toHaveLength(4);
    expect(root.querySelectorAll("svg path")).toHaveLength(4);
  } finally {
    await dom.cleanup();
  }
});

test("a source project ID collision never joins a session, even if work links that run elsewhere", () => {
  const sample = example();
  sample.operational.liveWork!.runs[1].projectId = "p2";
  expect(portfolio(sample, "p1")?.runs?.map(run => run.id)).toEqual(["beta"]);
  expect(portfolio(sample, "p2")?.runs).toEqual([]);
  sample.strategy!.work = [];
  expect(portfolio(sample, "p1")?.runs).toEqual([]);
});

test("unlinked current work and its exceptions survive all views and follow configured panels", async () => {
  const sample = example();
  const strategy = sample.strategy!;
  strategy.view = "current";
  strategy.work[0].projects = [];
  strategy.records = [];
  strategy.rollups = [];
  strategy.links = [];
  strategy.measurements = [];
  strategy.rules = [];
  strategy.exceptions = [{ work: { kind: "run", id: "beta" }, reason: "blocked", severity: "warning" }];
  strategy.totals = { mission: 0, goal: 0, project: 0, work: 1 };
  sample.panels = sample.panels.slice(2);
  expect(validWall(sample, { view: "current" }, sample.observedAt)).toBe(true);
  const dom = mountDom();
  const source = feed();
  source.seed({ state: "ready", snapshot: sample });
  const root = dom.container;
  try {
    await act(async () => dom.root.render(<Wall watch={source.watch} />));
    for (const mode of ["panels", "hierarchy", "graph"]) {
      await selectMode(root, mode);
      expect(root.textContent).toContain("Check sizing");
      expect(root.textContent).toContain("No project in this view");
      expect(root.textContent).toContain("Blocked");
      expect(root.textContent).not.toContain("Nothing to show");
    }
    source.seed({ state: "ready", snapshot: { ...sample, panels: [sample.panels[0]] } });
    await act(async () => source.refresh());
    expect(root.textContent).not.toContain("Blocked");
    source.seed({ state: "ready", snapshot: { ...sample, panels: [sample.panels[1]] } });
    await act(async () => source.refresh());
    expect(root.textContent).toContain("Blocked");
    expect(root.textContent).not.toContain("No project in this view");
  } finally {
    await dom.cleanup();
  }
});

test("a removed focused record returns focus to the selector without stealing focus from the header", async () => {
  const sample = example();
  const dom = mountDom();
  const source = feed();
  const root = dom.container;
  const refresh = (full: boolean) => act(async () => {
    source.seed({ state: "ready", snapshot: full ? sample : { ...sample, panels: sample.panels.slice(1) } });
    source.refresh();
  });
  source.seed({ state: "ready", snapshot: sample });
  try {
    await act(async () => dom.root.render(<Wall watch={source.watch} />));
    const title = () => root.querySelector<HTMLElement>(".portfolio-title")!;
    title().focus();
    await refresh(false);
    expect(document.activeElement).toBe(root.querySelector(".portfolio-tools select"));
    await refresh(true);
    title().focus();
    const header = root.querySelector<HTMLButtonElement>(".wall-fullscreen button")!;
    header.focus();
    await refresh(false);
    expect(document.activeElement).toBe(header);
  } finally {
    await dom.cleanup();
  }
});

test("a selected mission or goal never falls back to unfiltered Live work when Projects is omitted", async () => {
  const dom = mountDom();
  const source = feed();
  const sample = example();
  sample.panels[3].id = "live-work";
  sample.panels = sample.panels.filter(panel => panel.id !== "projects");
  expect(validWall(sample, {}, sample.observedAt)).toBe(true);
  source.seed({ state: "ready", snapshot: sample });
  const root = dom.container;
  const live = () => root.querySelector('[data-panel="live-work"]')!;
  try {
    await act(async () => dom.root.render(<Wall watch={source.watch} />));
    expect(live().querySelector(".wall-live")).toBeTruthy();
    for (const panel of ["missions", "goals"]) {
      await act(async () => root.querySelector<HTMLElement>(`[data-panel="${panel}"] .portfolio-title`)!.click());
      expect(live().querySelector(".wall-live, summary")).toBeNull();
      expect(live().textContent).toContain("No matching sessions.");
      expect(live().textContent).not.toContain("Unavailable");
      expect(live().textContent).not.toContain("Review layout");
    }
    const next = serviceWall();
    next.panels = sample.panels;
    expect(validWall(next, {}, next.observedAt)).toBe(true);
    source.seed({ state: "ready", snapshot: next });
    await act(async () => source.refresh());
    expect(live().textContent).toContain("Unavailable");
    expect(live().textContent).not.toContain("No matching sessions.");
  } finally {
    await dom.cleanup();
  }
});
