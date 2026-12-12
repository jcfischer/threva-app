import assert from "node:assert/strict";
import { realpathSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { WallCatalog, WallCatalogEdit, WallObservation, WallSelection, WallSnapshot } from "@the-metafactory/cortex/desk-api";

export const api = "/api/desk/wall/v1/";
export const review = "https://github.com/example/service/issues/12";

export const sampleCriterion = {
  id: "privateGate",
  label: "Check pilot staffing",
  state: "passed",
  evidence: { summary: "Shift coverage confirmed", href: review },
} as const;

const evidenceMarkers = [sampleCriterion.id, sampleCriterion.label, sampleCriterion.evidence.summary]
  .map(marker => marker.toLowerCase());

export function sampleRuns() {
  const base = { source: "soma", projectId: "service" };
  const waits = ["decision:12", "decision:12", "decision:120"].map((attentionKey, i) => ({
    ...base, id: "Rprivate" + String(i), sessionId: "Sprivate" + String(i), state: "waiting", waitingOn: "principal",
    title: i === 1 ? "Review follow-up" : "Review service plan", attentionKey,
    criteria: [sampleCriterion],
  }));
  return [...waits, { ...base, projectId: "Pprivate", id: "Ridle", sessionId: "Sidle", state: "dormant", title: "Survey design" }];
}

const launcher = `
const { wallRig } = await import("./src/surface/mc/testing/wall-rig.ts");
const { desk, runs, ui } = JSON.parse(process.env.SAMPLE);
const rig = wallRig(desk, () => ({
  version: 1, observedAt: Date.now(), sources: [{ source: "soma", state: "ready" }], spotlightRunId: null, runs
}), ui, [{kind:"run", id:"service", project:"Pprivate"}]);
function ready() { process.send({day: rig.day, origin: rig.origin, headers: rig.otp()}); }
process.on("message", command => {
  if (command === "stop") { rig[Symbol.dispose](); process.exit(0); }
  if (command === "restart") rig.restart();
  ready();
});
ready();
`;

interface Address { day: string; origin: string; headers: Record<string, string> }

export async function withSample(run: (command: (op?: "restart") => Promise<Address>, home: string) => Promise<void>) {
  const cortex = process.env.CORTEX_DIR;
  const soma = process.env.WALL_PROBE_SOMA;
  assert(cortex && soma, "Set CORTEX_DIR and WALL_PROBE_SOMA to local test sources");
  const home = realpathSync(mkdtempSync(join(tmpdir(), "threva-sample-")));
  try {
    const catalogHome = join(home, "catalog");
    const activations = join(home, "activations");
    const env = { HOME: home, TMPDIR: home, PATH: process.env.PATH, TZ: "UTC", SOMA_HOME: catalogHome, REFLEX_ACTIVATIONS_DIR: activations };
    mkdirSync(join(catalogHome, "profile"), { recursive: true });
    mkdirSync(activations);
    writeFileSync(join(catalogHome, "profile/purpose.md"), "## Missions\n- M1: Improve service\n- M2: Internal planning\n");
    writeFileSync(join(activations, "service.yaml"), "schema: metafactory/activation/v1\nactivations:\n  - id: response-time\n");
    const somaBin = join(home, "soma");
    const cli = resolve(cortex, soma);
    writeFileSync(somaBin, `#!/usr/bin/env bun
const child = Bun.spawnSync([process.execPath, ${JSON.stringify(cli)}, ...process.argv.slice(2)], {
  cwd: ${JSON.stringify(home)}, env: ${JSON.stringify(env)}, stdout: "inherit", stderr: "ignore"
});
process.exit(child.exitCode);
`, { mode: 0o700 });
    const goalCommand = (...args: string[]) => {
      const result = Bun.spawnSync([process.execPath, cli, "goal", ...args, "--home-dir", home, "--soma-home", catalogHome], { cwd: home, env });
      assert.equal(result.exitCode, 0, "Synthetic Soma goal failed");
      return result.stdout.toString().trim();
    };
    const goal = goalCommand("add", "--wording", "Reduce response time", "--supports", "M1", "--supports", "M2",
      "--sensor", "response-time", "--review-by", new Date(Date.now() + 86400000).toISOString().slice(0, 10));
    assert.match(goal, /^G\d+$/);
    goalCommand("activate", goal);
    const source = { items: [{ id: "agenda", kind: "todo", title: "Prepare agenda", dueDate: new Date().toISOString().slice(0, 10) }],
      events: [{ id: "planning", title: "Service planning", start: new Date(Date.now() + 600000), end: new Date(Date.now() + 2400000) }] };
    const desk = { enabled: true, displayName: "Sample", topN: 5, rangerUrl: "", somaBin, catalogHome,
      areas: [{ id: "work", label: "Work", color: "", repos: [], goals: [] }],
      sources: [{ id: "sample", area: "work", command: [process.execPath, "-e", "console.log(" + JSON.stringify(JSON.stringify(source)) + ")"], everySeconds: 600, timeoutSeconds: 3 }] };
    const sample = { desk, runs: sampleRuns(), ui: { dir: resolve("dist/ui") } };
    let reply = Promise.withResolvers<Address>();
    const server = Bun.spawn([process.execPath, "-e", launcher], {
      cwd: cortex, env: { ...env, SAMPLE: JSON.stringify(sample) }, stdout: "ignore",
      ipc(message: Address) { reply.resolve(message); },
    });
    const wait = () => Promise.race([reply.promise, server.exited.then(() => { throw Error("Sample server exited"); })]);
    try {
      const { day } = await wait();
      await seed(day, goal);
      await run(op => {
        reply = Promise.withResolvers<Address>();
        server.send(op ?? "address");
        return wait();
      }, home);
    } finally {
      if (server.exitCode === null) server.send("stop");
      await server.exited;
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

async function seed(day: string, goal: string) {
  const url = day + api + "catalog";
  const catalog = await (await fetch(url)).json() as WallCatalog;
  assert.equal(catalog.coverage.goals, "ready", "Check Soma catalog CLI");
  let expectedVersion = catalog.version;
  async function edit(change: WallCatalogEdit["change"]) {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-Request-Id": crypto.randomUUID() }, body: JSON.stringify({ change, expectedVersion }) });
    assert.equal(response.status, 200, change.op);
    expectedVersion = (await response.json() as WallCatalog).version;
  }
  const observe = (input: WallObservation) => edit({ op: "observe", input, id: goal });
  const now = Date.now();
  const at = (hours: number) => new Date(now - hours * 3600000).toISOString();
  await edit({ op: "project", project: { id: "Popen", title: "Field study", share: ["office", "public"], lifecycle: "active" } });
  await edit({ op: "project", project: { id: "Poffice", title: "Service desk", share: ["office"], lifecycle: "active" } });
  await edit({ op: "project", project: { id: "Pprivate", title: "Pilot evaluation", share: [], lifecycle: "active" } });
  for (const id of [goal, "M1"]) await edit({ op: "publish", id, share: ["office"] });
  for (const [from, to] of [[goal, "M1"], ["Poffice", goal], ["Pprivate", goal]]) {
    await edit({ op: "assign", from, to, confirmed: true, primary: true, share: from === "Pprivate" ? [] : ["office"] });
  }
  await observe({ type: "schedule", once: at(48).slice(0, 10) });
  await observe({ type: "assessment", status: "on-track", at: at(2) });
  for (const measurement of ["latency", "survey", "audit"]) {
    await observe({ type: "metric", measurement, direction: "lower", sensor: { name: measurement, freshHours: 2 }, baselineAt: at(24) });
  }
  await observe({ type: "sample", measurement: "survey", value: 3.125, at: at(9), unit: "min" });
  await observe({ type: "availability", measurement: "audit", available: false, at: at(1) });
  for (const [value, hours] of [[10, 24], [12, 1]]) await observe({ type: "sample", measurement: "latency", value, unit: "min", at: at(hours) });
  await observe({ type: "rule", measurement: "latency", confirmed: true,
    rule: { id: "redline", threshold: 10, tolerance: 0, graceHours: 0, unit: "min", signal: "at-risk" } });
  await edit({ op: "publish-metric", goal, id: "latency", share: ["office"] });
}

const restricted = /Internal planning|\bM2\b|Pprivate|Pilot evaluation|Survey design|Ridle|Rprivate|Sprivate|Sidle|Review follow-up|Review service plan|decision:12|github\.com\/example|Prepare agenda|Service planning|redline|Morning sample|Synthetic unsent draft|\b(?:survey|audit)\b|3\.125|(?:10|12) min|"(?:value|threshold|delta)"\s*:\s*(?:10|12|2)\b/i;

export function cleanSample(text: string, challenge?: string) {
  let decoded = text;
  for (let depth = 0; depth <= 3; depth++) {
    const lower = decoded.toLowerCase();
    const evidence = evidenceMarkers.some(marker => lower.includes(marker));
    assert(!evidence && !restricted.test(decoded) && !(challenge && decoded.includes(challenge)), "Restricted sample data escaped its audience");
    const next = decoded.replaceAll("+", " ").replace(/%([0-9a-f]{2})/gi,
      (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
    if (next === decoded) return;
    decoded = next;
  }
  throw Error("Excessive encoding in sample output");
}

export function checkWaits(rows: WallSnapshot["operational"]["needsYou"]) {
  assert.deepEqual(rows.map(row => row.id).sort(), ["Rprivate0", "Rprivate2"]);
}

export function checkShared(snapshot: WallSnapshot, audience: "office" | "public") {
  const { strategy, operational } = snapshot;
  cleanSample(JSON.stringify(snapshot));
  assert.equal(snapshot.audience, audience);
  assert(strategy);
  assert.deepEqual(strategy.rules, []);
  assert.deepEqual(strategy.work, []);
  assert.deepEqual(strategy.needsYou, []);
  assert.deepEqual(operational.needsYou, []);
  assert.deepEqual(operational.comingUp, []);
  assert.equal(operational.now, null);
  assert.equal(operational.liveWork, null);
  assert.equal(operational.placement, null);
  if (audience === "public") {
    assert.deepEqual(strategy.records.map(row => row.title), ["Field study"]);
    assert.deepEqual(strategy.links, []);
    assert.deepEqual(strategy.measurements, []);
    return;
  }
  const goal = strategy.records.find(row => row.kind === "goal")?.id;
  assert(goal);
  assert.deepEqual(strategy.records.map(row => row.id).sort(), [goal, "M1", "Poffice", "Popen"].sort());
  assert.deepEqual(strategy.links.map(link => link.from + "/" + link.to).sort(), [goal + "/M1", "Poffice/" + goal].sort());
  assert.deepEqual(strategy.measurements, [{ id: "latency", goal, masked: true }]);
}

export async function checkStorage(page: { evaluate(read: () => string): Promise<string> }, challenge: string) {
  const stored = await page.evaluate(() => {
    function entries(store: Storage) {
      return Array.from({ length: store.length }, (_, index) => {
        const key = store.key(index);
        return [key, key === null ? null : store.getItem(key)];
      });
    }
    return JSON.stringify([entries(window.localStorage), entries(window.sessionStorage), document.cookie]);
  });
  cleanSample(stored, challenge);
}

export const selections = {
  view: ["current", "exceptions", "portfolio"],
  comparison: ["previous-month", "previous-week", "baseline"],
  horizon: ["now", "this-week", "next-30-days", "today"],
  severity: ["critical", "warning", "attention", "informational"],
} as const satisfies { [K in keyof Required<WallSelection>]: readonly WallSelection[K][] };

export function displayRequest(origin: string, url: string, method: string) {
  const target = new URL(url);
  if (url !== origin + target.pathname + target.search || url.includes("%")) return false;
  if (method === "POST") return url === origin + api + "pair";
  if (method !== "GET") return false;
  if (target.pathname === api + "snapshot" || target.pathname === api + "changes") {
    if (target.searchParams.toString() !== target.search.slice(1)) return false;
    for (const [key, value] of target.searchParams) {
      if (!Object.hasOwn(selections, key) || target.searchParams.getAll(key).length !== 1) return false;
      const choices: readonly string[] = selections[key as keyof WallSelection];
      if (!choices.includes(value)) return false;
    }
    return true;
  }
  return ["/", "/wall.js", "/wall.css", api + "capabilities"].includes(target.pathname) && !target.search;
}
