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
  expect(new Headers(init?.headers).get("X-Desk-Wall-Reviews")).toBe("1");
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
  expect(dom.container.textContent).toContain("Cortex supplied history only");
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

const pending = { id: "G1", cadence: "weekly", nextReview: "2032-02-29", once: "2032-02-29", overdue: false } as const;
const undated = { id: "G2", cadence: "quarterly", overdue: false } as const;

test("effective reviews come from the matching row and never from an old schedule or the browser clock", async () => {
  catalog.reviewSchedules = [pending, undated];
  catalog.history.push({ id: "G1", input: { type: "schedule", once: "2025-02-01" } });
  await render();
  await choose("record", "G2");
  expect(dom.container.textContent).toContain("Current schedule · Quarterly · No due date");
  expect(field("once").value).toBe("");
  await choose("record", "G1");
  expect(dom.container.textContent).toContain("Current schedule · Weekly · Due date (UTC) 2032-02-29");
  expect(field("once").value).toBe(pending.once);
  fill("measurement", "unrelated");
  fill("once", "2033-03-01");
  catalog.reviewSchedules[0] = { ...pending, once: "2033-03-01", nextReview: "2033-03-01" };
  await click("Replace schedule");
  expect(changes[0]).toEqual({ op: "observe", id: "G1", input: { type: "schedule", once: "2033-03-01", cadence: "weekly" } });
  expect(field("measurement").value).toBe("unrelated");
  expect(field("once").value).toBe("2033-03-01");
  await click("Save measurement settings");
  expect(field("once").value).toBe("2033-03-01");
  catalog.reviewSchedules[0] = { id: "G1", cadence: "weekly", lastReview: "2028-02-28T23:59:59.999Z", nextReview: "2028-03-06", overdue: false };
  await click("Record completed review now");
  expect(field("once").value).toBe("");
  expect(dom.container.textContent).toContain("Due date (UTC) 2028-03-06");
  expect(dom.container.textContent).toContain("Last review · 2028-02-28T23:59:59.999Z");
  await click("Replace schedule");
  expect(changes.at(-1)).toMatchObject({ input: { type: "schedule", cadence: "weekly" } });
  expect(changes.at(-1)).not.toHaveProperty("input.once");
});

test("German due state uses the supplied overdue flag, including dates beyond the browser clock", async () => {
  catalog.reviewSchedules = [{ ...pending, overdue: true }, undated];
  await render("de");
  await choose("record", "G1");
  expect(dom.container.textContent).toContain("Aktueller Prüfplan · Wöchentlich · Überfällig · Fällig am (UTC) 2032-02-29");
  await choose("record", "G2");
  expect(dom.container.textContent).toContain("Vierteljährlich · Kein Fälligkeitsdatum");
});

test("missing, duplicate, reordered, malformed and inconsistent review rows are rejected when the lookup is present", async () => {
  for (const reviewSchedules of [
    [], null, [pending], [pending, pending], [undated, pending], [pending, { ...undated, id: "G3" }],
    [{ ...pending, cadence: "daily" }, undated], [{ ...pending, once: "2032-03-01" }, undated],
    [{ ...pending, nextReview: "2032-02-30", once: "2032-02-30" }, undated],
    [{ ...pending, lastReview: "2024-02-03T24:00:00Z" }, undated],
    [{ ...pending, lastReview: "2024-02-03T17:20:00+03:00" }, undated],
    [pending, { ...undated, nextReview: "2032-03-01" }],
    [pending, { ...undated, lastReview: "2024-03-01T10:00:00Z" }],
    [{ ...pending, lastReview: "1969-12-31T23:59:59.999Z" }, undated],
    [pending, { ...undated, overdue: true }], [pending, { ...undated, extra: true }],
  ]) {
    const bad = portfolioClient(async () => Response.json({ ...catalog, reviewSchedules }));
    expect((await bad.read()).ok).toBe(false);
    expect((await bad.write({ expectedVersion: catalog.version, change: { op: "delete", id: "P1" } }, newRequestId())).ok).toBe(false);
  }
});

test("UTC timestamps include the epoch but reject earlier observations", async () => {
  const read = (at: string) => portfolioClient(async () => Response.json({
    ...catalog, history: [{ id: "G1", input: { type: "review", at } }],
    reviewSchedules: [{ ...pending, lastReview: at }, undated],
  })).read();
  expect((await read("1970-01-01T00:00:00Z")).ok).toBe(true);
  expect((await read("1969-12-31T23:59:59Z")).ok).toBe(false);
});

test("workspace loads records, searches locally and opens the inspector before any write", async () => {
  catalog.records[0].title = "Summer garden";
  await act(async () => { dom.root.render(<Portfolio workspace client={client} />); });
  expect(dom.container.querySelectorAll(".portfolio-nav button")).toHaveLength(2);
  expect(field("id")).toBeNull();
  const search = field("filter");
  await act(async () => {
    search.value = "G2";
    search.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  expect(dom.container.querySelectorAll(".portfolio-nav button")).toHaveLength(1);
  await act(async () => { dom.container.querySelector<HTMLButtonElement>(".portfolio-nav button")!.click(); });
  expect(dom.container.querySelector(".portfolio-inspector h3")?.textContent).toContain("G2");
  await click("New project");
  expect(field("id")).toBeTruthy();
  expect(changes).toEqual([]);
});

test("an empty workspace offers explicit creation without a selection prompt", async () => {
  catalog.records = [];
  await act(async () => { dom.root.render(<Portfolio workspace client={client} />); });
  expect(dom.container.textContent).toContain("No projects yet");
  expect(dom.container.textContent).not.toContain("Select a record");
  expect(field("id")).toBeNull();
  await click("New project");
  expect(field("id")).toBeTruthy();
  expect(changes).toEqual([]);
});

test("the workspace rejects stale structural writes and clears the inspector before reloading", async () => {
  let attempts = 0;
  const browser = portfolioClient(async (path, init) => {
    const headers = new Headers(init?.headers);
    if (init?.method === "POST") {
      expect(path).toBe("/api/desk/portfolio/projects");
      if (typeof init.body !== "string") throw Error("Expected JSON");
      const change = JSON.parse(init.body) as { expectedRevision: string; confirmed: boolean };
      expect(change.expectedRevision).toBe("c".repeat(64));
      expect(change.confirmed).toBe(true);
      expect(headers.has("X-Request-Id")).toBe(true);
      attempts++;
      return new Response(null, { status: 409 });
    }
    expect(headers.get("X-Desk-Portfolio")).toBe("1");
    return Response.json({ ...catalog, portfolio: { status: "ready", editor: { revision: "c".repeat(64) },
      projects: [{ id: "P1", title: "Greenhouse", lifecycle: "active", parent: null,
        contributesTo: [], addGoals: [], excludeGoals: [], effectiveGoals: [] }] } });
  });
  await act(async () => { dom.root.render(<Portfolio workspace client={browser} />); });
  await click("Project tree");
  await click("Edit project");
  await click("Review changes");
  expect(attempts).toBe(0);
  await click("Confirm changes");
  expect(attempts).toBe(1);
  expect(dom.container.textContent).not.toContain("Greenhouse");
  expect(dom.container.textContent).toContain("The catalog changed");
  await click("Reload");
  expect(dom.container.textContent).toContain("Greenhouse");
  expect(attempts).toBe(1);
});

test("an unavailable strategic source offers setup guidance without falling back to a separate new project", async () => {
  catalog.portfolio = { status: "unavailable", projects: [] };
  catalog.records.unshift({ id: "P1", kind: "project", source: "threva", title: "Existing project", share: [], lifecycle: "draft" });
  await act(async () => { dom.root.render(<Portfolio workspace client={client} />); });
  expect(dom.container.textContent).toContain("mc.desk.soma.projectEdits");
  expect(dom.container.textContent).not.toContain("New project");
  expect(dom.container.textContent).toContain("Save project");
  expect(changes).toEqual([]);
});

test("a read-only strategic tree cannot create a parallel Desk project", async () => {
  catalog.portfolio = { status: "ready", projects: [] };
  await act(async () => { dom.root.render(<Portfolio workspace client={client} />); });
  expect(dom.container.textContent).not.toContain("New project");
  await click("Project tree");
  expect(dom.container.textContent).toContain("mc.desk.soma.projectEdits");
  expect(changes).toEqual([]);
});

test("a malformed project response cannot present an editor with missing goals or dangling connections", async () => {
  const project = { id: "P1", title: "Garden", lifecycle: "active", parent: null, contributesTo: [],
    addGoals: [], excludeGoals: [], effectiveGoals: [] };
  async function available(patch: object, coverage = catalog.coverage) {
    const client = portfolioClient(async () => Response.json({
      ...catalog, coverage, portfolio: { status: "ready", editor: { revision: "c".repeat(64) },
        projects: [{ ...project, ...patch }] },
    }));
    return (await client.read()).ok;
  }
  expect(await available({})).toBe(true);
  expect(await available({ excludeGoals: ["G3"] })).toBe(false);
  expect(await available({ contributesTo: ["P2"] })).toBe(false);
  expect(await available({ parent: "P1" })).toBe(false);
  expect(await available({}, { ...catalog.coverage, goals: "unavailable" })).toBe(false);
});

test("a rootless parent cycle cannot vanish into a seemingly empty tree", async () => {
  const node = { title: "Garden", lifecycle: "active", contributesTo: [], addGoals: [], excludeGoals: [], effectiveGoals: [] };
  const browser = portfolioClient(async () => Response.json({ ...catalog, portfolio: {
    status: "ready", projects: [{ ...node, id: "P1", parent: "P2" }, { ...node, id: "P2", parent: "P1" }],
  } }));
  expect((await browser.read()).ok).toBe(false);
});

function reviewCatalog(): Catalog {
  return { ...catalog, portfolio: { status: "ready", editor: { revision: "c".repeat(64) },
    projects: [{ id: "P1", title: "Garden", lifecycle: "active", parent: null, contributesTo: [], effectiveGoals: [], addGoals: [], excludeGoals: [] }],
    work: null,
    discovery: { version: "a".repeat(64), sources: [], rules: [], overrides: [], decisions: [],
      inbox: [{ kind: "assignment", id: "match", source: "desk", work: "item", title: "Review draft" }] },
    health: {
      preferences: [], events: [], history: [], rollups: null,
      current: [{ id: "P1", status: "unknown", progress: null, signals: [{ kind: "goals", value: null, threshold: 1, status: "unknown" }] }],
      comparison: { from: 1, to: 2, changes: [{ id: "P1", before: "at-risk", after: "unknown", delta: null }] },
    },
  } };
}

const repository = "github:github.com/example/repo";
test.each([
  ["empty", ""],
  ["duplicate", repository + "\n" + repository],
  ["excessive", [1, 2, 3, 4, 5].map(id => repository + String(id)).join("\n")],
])("review explains %s source selections before requesting approval", async (_, entries) => {
  let writes = 0;
  const browser = portfolioClient(async (_, init) => {
    if (init?.method === "POST") writes++;
    return Response.json(reviewCatalog());
  });
  await act(async () => { dom.root.render(<Portfolio workspace client={browser} />); });
  await click("Work review · 1");
  const repos = dom.container.querySelector<HTMLTextAreaElement>('textarea[name="repositories"]')!;
  repos.value = entries;
  await click("Refresh selected sources");
  expect(dom.container.textContent).toContain("Choose Balance tasks or enter up to four different repositories.");
  expect(dom.container.textContent).not.toContain("Confirm changes");
  repos.value = "";
  field("desk").checked = true;
  await click("Refresh selected sources");
  expect(dom.container.textContent).toContain("Confirm changes");
  expect(writes).toBe(0);
});

async function openReview() {
  const sample = reviewCatalog();
  const portfolio = sample.portfolio!;
  portfolio.projects.push({ ...portfolio.projects[0], id: "P2", title: "Office" });
  const rule = { project: "P1", source: "github:github.com/example/repo" };
  portfolio.discovery!.rules.push({ ...rule, label: "desk" }, { ...rule, pathPrefix: "desk" });
  let reads = 0;
  const browser = portfolioClient(async () => { reads++; return Response.json(sample); });
  await act(async () => { dom.root.render(<Portfolio workspace client={browser} />); });
  await click("Work review · 1");
  return { portfolio, reads: () => reads };
}

test("reselecting the active review interval keeps the project and skips the request", async () => {
  const { reads } = await openReview();
  await choose("targetProject", "P2");
  await click("7 days");
  expect(reads()).toBe(1);
  expect(dom.container.textContent).toContain("Accept P2");
});

test("rule removal distinguishes a path from a label with the same value", async () => {
  await openReview();
  for (const [index, label] of ["Exact label", "Path prefix"].entries()) {
    const remove = Array.from(dom.container.querySelectorAll("button")).filter(b => b.textContent === "Remove rule");
    await act(async () => { remove[index].click(); });
    expect(dom.container.querySelector(".project-preview")!.textContent).toContain(label + " desk");
    await click("Cancel");
  }
});

test("unavailable work is distinct from no observed work after reload", async () => {
  const { portfolio } = await openReview();
  expect(dom.container.textContent).not.toContain("No observed work");
  expect(dom.container.querySelector(".work-review")!.textContent).toContain("Source unavailable");
  portfolio.work = [];
  await click("Reload");
  expect(dom.container.textContent).toContain("No observed work");
});

test("review decisions require confirmation and reject a stale version without retaining the inbox", async () => {
  const writes: unknown[] = [];
  const browser = portfolioClient(async (path, init) => {
    const headers = new Headers(init?.headers);
    expect(headers.get("X-Desk-Discovery")).toBe("1");
    expect(headers.get("X-Desk-Health")).toBe("7");
    if (init?.method !== "POST") return Response.json(reviewCatalog());
    expect(path).toBe("/api/desk/portfolio/discovery");
    expect(headers.get("X-Request-Id")).toBeTruthy();
    if (typeof init.body !== "string") throw Error("Expected JSON");
    writes.push(JSON.parse(init.body));
    return new Response(null, { status: 409 });
  });
  await act(async () => { dom.root.render(<Portfolio workspace client={browser} />); });
  await click("Work review · 1");
  expect(dom.container.textContent).toContain("At risk → Unknown · Unknown");
  await click("Reject");
  await click("Cancel");
  await click("Accept P1");
  expect(writes).toEqual([]);
  await click("Confirm changes");
  expect(writes).toEqual([{ expectedVersion: "a".repeat(64), approved: true, action: { kind: "review", decision: "accept", id: "match", project: "P1" } }]);
  expect(dom.container.textContent).not.toContain("Review draft");
  expect(dom.container.textContent).toContain("The catalog changed");
});

test("discovery requires an editor and validates nested signals and the returned receipt", async () => {
  const sample = reviewCatalog().portfolio!;
  for (const portfolio of [{ ...sample, editor: undefined }, { ...sample, health: { ...sample.health, current: [{}] } }]) {
    const browser = portfolioClient(async () => Response.json({ ...catalog, portfolio }));
    expect((await browser.read()).ok).toBe(false);
  }
  const browser = portfolioClient(async () => Response.json({ discovery: sample.discovery, work: null,
    receipt: { requestId: "other", at: 123, replayed: false } }));
  expect(await browser.discover({ kind: "refresh", repositories: [], desk: true }, "a".repeat(64), 1, newRequestId())).toBe(0);
});

test("Wall sharing keeps unsupported field combinations out of the approval preview", async () => {
  const sample = reviewCatalog();
  sample.portfolio!.discovery!.releases = [];
  const browser = portfolioClient(async () => Response.json(sample));
  await act(async () => { dom.root.render(<Portfolio workspace client={browser} />); });
  await click("Work review · 1");
  const form = field("title").form!;
  field("title").checked = true;
  field("trend").checked = true;
  await act(async () => { form.requestSubmit(); });
  expect(form.querySelector('[role="alert"]')?.textContent).toContain("Select progress");
  expect(dom.container.querySelector(".project-preview")).toBeNull();
  field("progress").checked = true;
  await act(async () => { form.requestSubmit(); });
  expect(dom.container.querySelector(".project-preview")?.textContent).toContain("Progress trends");
});

test("an archived project can revoke a release without submitting new permissions", async () => {
  const sample = reviewCatalog();
  sample.portfolio!.projects[0].lifecycle = "archived";
  sample.portfolio!.discovery!.releases = [{ project: "P1", audience: "personal", fields: ["title"], work: [] }];
  const browser = portfolioClient(async () => Response.json(sample));
  await act(async () => { dom.root.render(<Portfolio workspace client={browser} />); });
  await click("Work review · 1");
  expect(dom.container.querySelector('input[name="title"]')).toBeNull();
  await click("Revoke this release");
  expect(dom.container.querySelector(".project-preview")?.textContent).toContain("P1 → Personal");
});

test("missing released work blocks field changes while keeping revocation available", async () => {
  const sample = reviewCatalog();
  sample.portfolio!.discovery!.releases = [{ project: "P1", audience: "personal", fields: ["title", "progress"], work: ["old"] }];
  const browser = portfolioClient(async () => Response.json(sample));
  await act(async () => { dom.root.render(<Portfolio workspace client={browser} />); });
  await click("Work review · 1");
  expect(dom.container.textContent).toContain("Some shared work is unavailable");
  expect(dom.container.querySelector('input[name="title"]')).toBeNull();
  await click("Revoke this release");
  expect(dom.container.querySelector(".project-preview")?.textContent).toContain("P1 → Personal");
});

test("Wall sharing starts private, requires review and revokes only the selected audience", async () => {
  const sample = reviewCatalog();
  const hierarchy = sample.portfolio!;
  const discovery = hierarchy.discovery!;
  discovery.releases = [
    { project: "P1", audience: "office", fields: ["title"], work: [] },
    { project: "P1", audience: "public", fields: ["title"], work: [] },
  ];
  const writes: unknown[] = [];
  const browser = portfolioClient(async (_path, init) => {
    expect(new Headers(init?.headers).get("X-Desk-Releases")).toBe("1");
    if (init?.method !== "POST") return Response.json(sample);
    if (typeof init.body !== "string") throw Error("Expected JSON");
    writes.push(JSON.parse(init.body));
    discovery.releases = discovery.releases?.filter(row => row.audience !== "office");
    return Response.json({ discovery, work: null, receipt: { at: 1, replayed: false, requestId: new Headers(init.headers).get("X-Request-Id") } });
  });
  await act(async () => { dom.root.render(<Portfolio workspace client={browser} />); });
  await click("Work review · 1");
  expect(dom.container.textContent).toContain("No fields released");
  expect(dom.container.querySelector<HTMLInputElement>('input[name="title"]')?.checked).toBe(false);
  async function audience(value: string) {
    const target = Array.from(dom.container.querySelectorAll("select")).find(select =>
      select.labels[0]?.firstChild?.textContent?.trim() === "Audience")!;
    await act(async () => { target.value = value; target.dispatchEvent(new window.Event("change", { bubbles: true })); });
  }
  await audience("office");
  await click("Revoke this release");
  await click("Cancel");
  expect(writes).toEqual([]);
  await click("Revoke this release");
  await click("Confirm changes");
  expect(writes).toEqual([{ approved: true, expectedVersion: discovery.version,
    action: { kind: "release", audience: "office", project: "P1", fields: [], work: [] } }]);
  expect(dom.container.textContent).toContain("No fields released");
  expect(dom.container.textContent).not.toContain("Revoke this release");
  await audience("public");
  expect(dom.container.textContent).toContain("Revoke this release");
  expect(field("title").checked).toBeTrue();
});
