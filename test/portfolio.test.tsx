import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { newRequestId } from "@desk/request-id";
import { portfolioClient, type Catalog, type Change } from "@desk/portfolio";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { Portfolio } from "../src/ui/settings/portfolio";
import { mountDom, type MountedDom } from "./fixtures/dom";

let dom: MountedDom;
let catalog: Catalog;
let changes: Change[];
let failure: number;
const ids = new Set<string>();
beforeEach(() => {
  dom = mountDom(["FormData"]);
  changes = [];
  failure = 0;
  catalog = {
    version: "a".repeat(64), revision: 0, records: ["G1", "G2"].map(id => ({
      id, title: id, lifecycle: "active", kind: "goal", source: "soma", share: [],
    })),
    coverage: { projects: "ready", goals: "ready", missions: "unavailable" },
    links: [], assignments: [], history: [], publications: [], memberships: [],
  };
});
afterEach(async () => { await dom.cleanup(); });
const client = portfolioClient(async (path, init) => {
  expect(path).toBe("/api/desk/wall/v1/catalog");
  expect(init?.mode).toBe("same-origin");
  expect(init?.cache).toBe("no-store");
  if (init?.method === "POST") {
    const id = new Headers(init.headers).get("x-request-id");
    expect(id).toBeTruthy();
    expect(ids.has(id!)).toBe(false);
    ids.add(id!);
    const { expectedVersion, change } = JSON.parse(init.body as string) as { expectedVersion: string; change: Change };
    expect(expectedVersion).toBe(catalog.version);
    changes.push(change);
    if (failure) return new Response(null, { status: failure });
    if (change.op === "project") catalog.records.push({ ...change.project, source: "threva", kind: "project" });
    if (change.op === "assign") {
      catalog.assignments = catalog.assignments.filter(a => a.to !== change.to);
      const { op, confirmed, ...edge } = change;
      catalog.assignments.push(edge);
    }
    if (change.op === "observe") catalog.history.push({ id: change.id, input: change.input });
    catalog.version = (++catalog.revision).toString().padStart(64, "0");
  }
  return Response.json(catalog);
});
async function click(name: string) {
  const target = Array.from(dom.container.querySelectorAll("button")).find(b => b.textContent === name);
  if (!target) throw Error(name);
  await act(async () => { target.click(); });
}
async function choose(key: string, value: string) {
  const select = dom.container.querySelector<HTMLSelectElement>(`select[name="${key}"]`)!;
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
}
function field(key: string) {
  return dom.container.querySelector<HTMLInputElement>(`input[name="${key}"]`)!;
}
function fill(key: string, value: string) {
  field(key).value = value;
}
async function render(locale: "en" | "de" = "en") {
  await act(async () => {
    dom.root.render(<I18nProvider value={createI18n(locale)}><Portfolio client={client} /></I18nProvider>);
  });
  expect(dom.container.querySelector("form")).toBeNull();
  await click(locale === "de" ? "Portfolio öffnen" : "Open portfolio");
}

test("an orphan persists and two confirmed links retain zero weight and change primary explicitly", async () => {
  await render();
  expect(dom.container.textContent).toContain("Source unavailable");
  fill("id", "P1");
  fill("name", "Service desk");
  await click("Save project");
  expect(changes).toEqual([{ op: "project", project: { id: "P1", title: "Service desk", lifecycle: "draft", share: [] } }]);
  const link = async (to: string, primary: boolean) => {
    await choose("parent", to);
    dom.container.querySelector<HTMLInputElement>('[name="primary"]')!.checked = primary;
    fill("weight", "0");
    await click("Confirm assignment");
    expect(changes.at(-1)).toEqual({ op: "assign", from: "P1", to, primary, weight: 0, confirmed: true, share: [] });
  };
  await link("G1", true);
  await link("G2", false);
  await link("G1", false);
  await link("G2", true);
  expect(catalog.assignments.filter(a => a.primary).map(a => a.to)).toEqual(["G2"]);
});

test("a schedule, metric, approval, reading and assessment never record a review", async () => {
  await render();
  await choose("record", "G1");
  expect(dom.container.textContent).toContain("Open Soma separately");
  expect(dom.container.querySelector("a")).toBeNull();
  await choose("cadence", "weekly");
  fill("once", "2031-02-05");
  await click("Replace schedule");
  fill("measurement", "delay");
  await click("Save measurement settings");
  await choose("metric", "delay");
  fill("ruleId", "slow");
  fill("ruleUnit", "min");
  fill("threshold", "10");
  fill("tolerance", "1.25");
  fill("grace", "2");
  await click("Approve rule");
  expect(changes[2]).toEqual({ op: "observe", id: "G1", input: { type: "rule", measurement: "delay", confirmed: true,
    rule: { id: "slow", threshold: 10, tolerance: 1.25, graceHours: 2, unit: "min", signal: "at-risk" } } });
  await choose("metric", "delay");
  fill("value", "11");
  fill("unit", "min");
  await click("Record sample now");
  await choose("rating", "on-track");
  await click("Save assessment");
  expect(catalog.history.map(e => e.input.type)).toEqual(["schedule", "metric", "rule", "sample", "assessment"]);
  expect(catalog.history[0]?.input).toEqual({ type: "schedule", cadence: "weekly", once: "2031-02-05" });
  expect(dom.container.textContent).not.toContain("Last review");
  await click("Record completed review now");
  expect(catalog.history.at(-1)?.input.type).toBe("review");
  expect(dom.container.textContent).toContain("Last review");
});

test("a stale edit clears the forms and requires a fresh read in German", async () => {
  await render("de");
  await choose("record", "G2");
  failure = 409;
  await click("Abgeschlossene Prüfung jetzt eintragen");
  expect(dom.container.textContent).toContain("Katalog");
  expect(dom.container.querySelector("form")).toBeNull();
  await click("Neu laden");
  expect(changes).toHaveLength(1);
});

test("refused writes and incompatible catalogs fail closed", async () => {
  const denied = portfolioClient(async () => new Response(null, { status: 403 }));
  expect((await denied.write({ expectedVersion: catalog.version, change: { op: "delete", id: "P1" } }, newRequestId())).ok).toBe(false);
  expect((await portfolioClient(async () => Response.json({})).read()).ok).toBe(false);
});

test("a sensor override and outage stay separate from review history", async () => {
  catalog.history.push({ id: "G1", input: { type: "metric", measurement: "latency", direction: "lower",
    sensor: { name: "service", freshHours: 24, overrideHours: 3 } } });
  await render();
  await choose("record", "G1");
  await choose("metric", "latency");
  fill("override", "6");
  await click("Save measurement settings");
  expect(changes[0]).toEqual({ op: "observe", id: "G1", input: { type: "metric", measurement: "latency", direction: "lower",
    sensor: { name: "service", freshHours: 24, overrideHours: 6 } } });
  await choose("metric", "latency");
  await click("Report sensor outage");
  expect(catalog.history.at(-1)?.input).toMatchObject({ type: "availability", available: false, measurement: "latency" });
  expect(dom.container.textContent).not.toContain("Last review");
});

test("incompatible publication status or history cannot populate editable forms", async () => {
  for (const fields of [
    { history: [{ id: "G1", input: { type: "metric", baselineAt: {} } }] },
    { publications: [{ id: "G1", share: ["office"] }] },
  ]) {
    const bad = portfolioClient(async () => Response.json({ ...catalog, ...fields }));
    expect((await bad.read()).ok).toBe(false);
  }
});

test("baseline choices preserve exact timestamps and include only matching goal samples", async () => {
  const at = "2025-01-01T09:12:03.041Z";
  catalog.history.push(
    { id: "G1", input: { type: "metric", measurement: "delay", direction: "lower" } },
    { id: "G1", input: { type: "sample", measurement: "delay", at, value: 12, unit: "min" } },
    { id: "G1", input: { type: "sample", measurement: "cost", at, value: 99, unit: "USD" } },
    { id: "G2", input: { type: "sample", measurement: "other", at, value: 33, unit: "min" } },
  );
  await render();
  await choose("record", "G1");
  await choose("metric", "delay");
  const baseline = dom.container.querySelector<HTMLSelectElement>("select[name=baseline]")!;
  expect(Array.from(baseline.options, o => o.textContent)).toEqual(["No baseline", at + " · 12 min"]);
  baseline.value = at;
  await click("Save measurement settings");
  expect(changes[0]).toMatchObject({ op: "observe", input: { type: "metric", baselineAt: at } });
});

test("a metric ID already assigned to another goal cannot be used", async () => {
  catalog.history.push({ id: "G2", input: { type: "metric", measurement: "delay", direction: "lower" } });
  await render();
  await choose("record", "G1");
  fill("measurement", "delay");
  await click("Save measurement settings");
  expect(changes).toEqual([]);
});

test("a departed native child leaves a removable assignment and no invented record", async () => {
  catalog.assignments.push({ from: "G3", to: "M1", primary: false, share: [] });
  await render();
  await click("Remove assignment · G3 → M1");
  expect(changes).toEqual([{ op: "remove", from: "G3", to: "M1" }]);
});

test("project IDs accept a hyphen and projects with history offer archiving instead of deletion", async () => {
  catalog.records.push({ id: "P1", kind: "project", title: "Desk", lifecycle: "active", source: "threva", share: [] });
  catalog.history.push({ id: "P1", input: { type: "review", at: "2025-01-01T10:00:00Z" } });
  await render();
  const pattern = dom.container.querySelector<HTMLInputElement>("input[name=id]")!.pattern;
  expect(new RegExp("^" + pattern + "$", "v").test("P1-2")).toBe(true);
  await choose("record", "P1");
  expect(dom.container.textContent).toContain("Archive this project");
  expect(dom.container.textContent).not.toContain("Delete unlinked project");
});

test("saving a review keeps the edited title, lifecycle and other pending forms", async () => {
  await render();
  fill("id", "P1");
  fill("name", "Original");
  await click("Save project");
  fill("name", "Pending title");
  await choose("life", "paused");
  fill("weight", "0.7");
  fill("once", "2031-07-04");
  await click("Record completed review now");
  expect(field("name").value).toBe("Pending title");
  expect(dom.container.querySelector<HTMLSelectElement>('select[name="life"]')!.value).toBe("paused");
  expect(field("weight").value).toBe("0.7");
  expect(field("once").value).toBe("2031-07-04");
  await click("Replace schedule");
  expect(field("once").value).toBe("");
  expect(field("name").value).toBe("Pending title");
  expect(changes.at(-1)).toMatchObject({ input: { type: "schedule", once: "2031-07-04" } });
});

test("only successful submissions reset the submitted form, and loss of access clears every draft", async () => {
  catalog.history.push({ id: "G1", input: { type: "metric", measurement: "delay", direction: "lower" } });
  await render();
  await choose("record", "G1");
  await choose("metric", "delay");
  fill("ruleId", "pending-rule");
  fill("value", "10");
  fill("unit", "min");
  failure = 400;
  await click("Record sample now");
  expect(field("value").value).toBe("10");
  failure = 0;
  await click("Record sample now");
  expect(field("value").value).toBe("");
  expect(field("ruleId").value).toBe("pending-rule");
  failure = 403;
  await click("Record completed review now");
  expect(dom.container.querySelector("form")).toBeNull();
  failure = 0;
  await click("Reload");
  await choose("record", "G1");
  await choose("metric", "delay");
  expect(field("ruleId").value).toBe("");
});

test("a historical one-off is never sent again unless entered in the replacement schedule", async () => {
  catalog.history.push({ id: "G1", input: { type: "schedule", cadence: "weekly", once: "2032-07-01" } });
  await render();
  await choose("record", "G1");
  expect(dom.container.textContent).toContain("Last schedule submitted (history only) · Weekly 2032-07-01");
  expect(field("once").value).toBe("");
  await click("Record completed review now");
  expect(dom.container.textContent).toContain("Last schedule submitted (history only) · Weekly 2032-07-01");
  await choose("cadence", "monthly");
  await click("Replace schedule");
  expect(changes.at(-1)).toEqual({ op: "observe", id: "G1", input: { type: "schedule", cadence: "monthly" } });
});

test("project outages suppress creation, editing and orphan project actions while goals remain available", async () => {
  catalog.coverage.projects = "unavailable";
  catalog.records.push({ id: "P1", kind: "project", source: "threva", title: "Old project", share: [], lifecycle: "draft" });
  catalog.assignments.push({ from: "P2", to: "G1", primary: false, share: [] });
  await render();
  expect(dom.container.textContent).toContain("Project · Source unavailable");
  expect(dom.container.textContent).not.toContain("Old project");
  expect(dom.container.textContent).not.toContain("New project");
  expect(dom.container.textContent).not.toContain("Remove assignment");
  expect(dom.container.querySelector("form")).toBeNull();
  await choose("record", "G1");
  await click("Record completed review now");
  expect(changes[0]).toMatchObject({ id: "G1", input: { type: "review" } });
});
