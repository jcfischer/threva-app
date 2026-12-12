import { expect, test } from "bun:test";
import { act, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { WallSelection } from "@desk/wall";
import { validWall } from "@desk/wall-snapshot";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { StrategyFilters } from "../src/ui/wall/strategy-filters";
import { StrategyPanel } from "../src/ui/wall/strategy";
import { mountDom } from "./fixtures/dom";
import { serviceWall } from "./fixtures/wall-strategy";

test("scope controls request only Desk selections, resetting conditional filters on a scope change", async () => {
  const dom = mountDom();
  let latest: WallSelection = {};
  function Toolbar() {
    const [selection, setSelection] = useState<WallSelection>({});
    return <StrategyFilters selection={selection} onSelect={next => { latest = next; setSelection(next); }} />;
  }
  const select = (position: number) => dom.container.querySelectorAll("select")[position];
  const choose = (position: number, value: string) => act(async () => {
    const control = select(position);
    control.value = value;
    control.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  try {
    await act(async () => dom.root.render(<Toolbar />));
    expect(select(0).value).toBe("portfolio");
    expect(select(1).value).toBe("baseline");
    await choose(0, "current");
    expect(select(1).value).toBe("today");
    for (const horizon of ["now", "today", "this-week", "next-30-days"] as const) {
      await choose(1, horizon);
      expect(latest).toEqual({ view: "current", horizon });
    }
    await choose(2, "previous-month");
    await choose(0, "exceptions");
    for (const severity of ["critical", "warning", "attention", "informational"] as const) {
      await choose(1, severity);
      expect(latest).toEqual({ view: "exceptions", severity, comparison: "previous-month" });
    }
    await choose(1, "all");
    expect(latest).toEqual({ view: "exceptions", comparison: "previous-month" });
    await choose(1, "critical");
    await choose(0, "current");
    expect(latest).toEqual({ view: "current", comparison: "previous-month" });
  } finally {
    await dom.cleanup();
  }
});

test("the agreement example passes the Wall boundary and separates assessment, readings, discrepancy and exceptions", () => {
  const snapshot = serviceWall();
  expect(validWall(snapshot, {}, snapshot.observedAt)).toBe(true);
  const panel = (id: "missions" | "goals" | "projects" | "exceptions") =>
    renderToStaticMarkup(<StrategyPanel id={id} strategy={snapshot.strategy} />);
  const missions = panel("missions");
  const goals = panel("goals");
  const projects = panel("projects");
  const exceptions = panel("exceptions");
  expect(missions).toContain("Improve service");
  expect(projects).toContain("Field study");
  for (const label of [
    "Reduce response time", "Build trust", "On track", "At risk", "Rule and assessment disagree",
    "Above 10 min", "Review overdue", "Fresh", "Lower is better", "12 min", "+2 min", "Goal baseline",
    "Stale", "Last reading", "4 points", "Unavailable", "Never measured", "2026-10-01T09:00:00Z", "2026-12-10",
  ]) expect(goals).toContain(label);
  for (const label of [
    "Unlinked project", "Review overdue", "At risk", "Rule and assessment disagree", "Stale", "Never measured", "Unavailable",
  ]) expect(exceptions).toContain(label);
  for (const view of [missions, goals, projects, exceptions]) {
    expect(view).not.toContain("%");
    expect(view).not.toContain("rule1");
  }
  const de = renderToStaticMarkup(<I18nProvider value={createI18n("de")}>
    <StrategyPanel id="goals" strategy={snapshot.strategy} />
    <StrategyFilters selection={{ view: "exceptions" }} onSelect={() => {}} />
  </I18nProvider>);
  for (const label of ["Ziele", "Im Plan", "Veraltet", "Schweregrad", "Alle Stufen", "Vorwoche", "Freigegebene Regel · Gefährdet · Above 10 min"]) {
    expect(de).toContain(label);
  }
});

test("rule approval, signal and condition follow the reading ID when rules arrive out of order", () => {
  const snapshot = serviceWall();
  const s = snapshot.strategy!;
  s.rules.unshift({ ...s.rules[0], id: "rule2", measurement: "r4", signal: "off-track", condition: "Below 3 points", unit: "points", threshold: 3 });
  s.measurements[3] = {
    id: "r4", goal: "g2", source: "manual", state: "fresh", direction: "higher", value: 1, unit: "points",
    at: "2026-12-12T09:00:00Z", trend: "insufficient-history", ruleId: "rule2", signal: "off-track",
  };
  s.exceptions = [{ record: "g2", measurement: "r4", ruleId: "rule2", reason: "off-track", severity: "critical" }];
  expect(validWall(snapshot, {}, snapshot.observedAt)).toBe(true);
  const view = renderToStaticMarkup(<StrategyPanel id="goals" strategy={s} />);
  const summaries = Array.from(view.matchAll(/<summary>(.*?)<\/summary>/g), match => match[1]);
  expect(summaries).toEqual(["Approved rule · At risk · Above 10 min", "Approved rule · Off track · Below 3 points"]);
});

test("new readings replace old evidence and masked projections remove personal values", async () => {
  const dom = mountDom();
  const snapshot = serviceWall();
  const s = snapshot.strategy!;
  const render = () => act(async () => dom.root.render(<StrategyPanel id="goals" strategy={snapshot.strategy} />));
  try {
    await render();
    expect(dom.container.querySelector("summary")?.textContent).toBe("Approved rule · At risk · Above 10 min");
    s.measurements = [{ id: "r1", goal: "g1", source: "service", state: "fresh", direction: "lower",
      value: 0.00005, unit: "min", at: "2026-12-12T10:00:00Z", trend: "insufficient-history" }];
    s.rules = [];
    s.exceptions = [];
    await render();
    expect(dom.container.textContent).toContain("0.00005 min");
    expect(dom.container.textContent).toContain("Insufficient history");
    expect(dom.container.textContent).not.toContain("12 min");
    expect(dom.container.querySelector("summary")).toBeNull();
    snapshot.audience = "office";
    snapshot.operational.coverage = { desk: "withheld", myDay: "withheld", calendar: "withheld", studio: "withheld", live: "withheld", placement: "withheld" };
    s.records = s.records.map(({ assessedAt, nextReview, ...rest }) => ({ ...rest, assessment: "unknown", overdue: false }));
    s.measurements = [{ id: "r1", goal: "g1", masked: true }];
    expect(validWall(snapshot, {}, snapshot.observedAt)).toBe(true);
    await render();
    expect(dom.container.textContent).toContain("Reading hidden");
    expect(dom.container.innerHTML).not.toContain("0.00005");
    expect(dom.container.querySelector("time")).toBeNull();
    expect(dom.container.textContent).not.toContain("On track");
  } finally {
    await dom.cleanup();
  }
});

test("empty, unavailable and current work without a project stay distinct", () => {
  const s = serviceWall().strategy!;
  s.records = [];
  const render = () => renderToStaticMarkup(<StrategyPanel id="projects" strategy={s} />);
  expect(render()).toContain("No projects in this view");
  s.coverage.projects = "unavailable";
  expect(render()).toContain("Unavailable");
  expect(render()).not.toContain("No projects in this view");
  s.coverage.projects = "ready";
  s.view = "current";
  s.work = [{ id: "task", kind: "task", title: "Interview customers", projects: [] }];
  expect(render()).toContain("Interview customers");
  expect(render()).toContain("No project in this view");
  expect(render()).not.toContain("No projects in this view");
  s.view = "exceptions";
  s.exceptions = [{ work: { kind: "task", id: "task" }, severity: "warning", reason: "blocked" }];
  const panels = renderToStaticMarkup(<>
    <StrategyPanel id="projects" strategy={s} />
    <StrategyPanel id="exceptions" strategy={s} />
  </>);
  expect(panels).toContain("No projects in this view");
  expect(panels).toContain("Interview customers");
  expect(panels).not.toContain("No matching entries");
});
