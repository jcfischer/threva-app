import { expect, test } from "bun:test";
import { watchWall, type WallSnapshot, type WallState } from "@desk/wall";
import { validWall } from "@desk/wall-snapshot";

const start = Date.parse("2026-01-01T00:00:00Z");
const base = "/api/desk/wall/v1/";
const origin = "http://wall-9988.localhost:9988";
const headers = { "X-Desk-Api-Version": "2.6.0" };
const json = (data: unknown) => Response.json(data, { headers });
const settle = () => Bun.sleep(0);

function empty(at = start): WallSnapshot {
  return {
    version: 1, observedAt: at, expiresAt: at + 30_000, audience: "public",
    panels: [{ id: "goals", x: 0, y: 0, w: 12, h: 6 }],
    operational: {
      coverage: { desk: "withheld", myDay: "withheld", calendar: "withheld", studio: "withheld", live: "withheld", placement: "withheld" },
      needsYou: [], now: null, comingUp: [], liveWork: null, placement: null,
    },
    strategy: {
      view: "portfolio", horizon: "today", comparison: "baseline", timeZone: "UTC",
      coverage: { missions: "ready", goals: "ready", projects: "ready", measurements: "ready" },
      records: [], links: [], measurements: [], rules: [], work: [], needsYou: [], exceptions: [],
      totals: { mission: 0, goal: 0, project: 0, work: 0 }, rollups: [],
    },
  };
}

function personal() {
  const result = empty();
  result.audience = "personal";
  result.operational.coverage = {
    desk: "ready", myDay: "ready", calendar: "ready", studio: "partial", live: "unavailable", placement: "unavailable",
  };
  const task = { id: "T1", title: "Prepare report", context: ["Service"] };
  result.operational.now = { ...task, selection: "manual" };
  result.operational.comingUp.push({ kind: "todo", ...task });
  const s = result.strategy!;
  const record = { lifecycle: "active", overdue: false, cadence: "monthly", assessment: "on-track" } as const;
  s.records.push(
    { ...record, source: "soma", kind: "goal", id: "G1", title: "Reduce delays" },
    { ...record, source: "threva", kind: "project", id: "P1", title: "Service" },
  );
  s.links.push({ from: "P1", to: "G1", primary: true, origin: "confirmed" });
  s.measurements.push({
    id: "m", goal: "G1", state: "fresh", unit: "min", source: "manual", value: 12,
    at: new Date(start).toISOString(), direction: "lower", trend: "insufficient-history",
    ruleId: "r", signal: "at-risk", discrepancy: true,
  });
  s.rules.push({
    id: "r", approved: true, signal: "at-risk", condition: "Above 10 min",
    unit: "min", threshold: 10, graceHours: 0, tolerance: 0, measurement: "m",
  });
  s.exceptions.push({ reason: "assessment-disagreement", severity: "attention", record: "G1", measurement: "m", ruleId: "r" });
  s.work.push({ kind: "task", id: task.id, title: task.title, projects: ["P1"] });
  s.totals = { mission: 0, goal: 1, project: 1, work: 1 };
  s.rollups = [{ id: "G1", goals: 0, projects: 1, work: 1 }, { id: "P1", goals: 0, projects: 0, work: 1 }];
  return result;
}

function display(autoOpen = true) {
  let at = start;
  const timers = new Map<() => void, number>();
  const calls: { path: string; init: RequestInit }[] = [];
  const states: WallState[] = [];
  const sockets: { url: string; socket: WebSocket }[] = [];
  const responses: (() => Promise<Response>)[] = [];
  const env = {
    origin,
    async get(path: string, init: RequestInit) {
      calls.push({ path, init });
      if (path === base + "capabilities") return json({ version: 1 });
      return responses.shift()?.() ?? json(empty(at));
    },
    connect(url: string) {
      const socket = { readyState: WebSocket.OPEN, close() {} } as WebSocket;
      if (autoOpen) queueMicrotask(() => socket.onopen?.(new Event("open")));
      sockets.push({ url, socket });
      return socket;
    },
    after(fn: () => void, ms: number) {
      timers.set(fn, at + ms);
      return () => { timers.delete(fn); };
    },
    now: () => at,
  };
  return {
    calls, sockets, env, states, responses, timers,
    publish: (result: WallState) => { states.push(result); },
    advance(ms: number) {
      at += ms;
      for (const [fn, until] of timers) {
        if (until > at) continue;
        timers.delete(fn);
        fn();
      }
    },
  };
}

test("missing capabilities, wrong major and fallback HTML stop before any Wall read or socket", async () => {
  for (const response of [
    new Response(null, { status: 404 }), new Response("<html>"), json({ version: 2 }), json({ version: 1, work: [] }),
    Response.json({ version: 1 }, { headers: { "X-Desk-Api-Version": "3.0.0" } }),
  ]) {
    const d = display();
    d.env.get = async (path, init) => { d.calls.push({ path, init }); return response; };
    watchWall({}, d.publish, d.env);
    await settle();
    expect(d.calls.map(c => c.path)).toEqual([base + "capabilities"]);
    expect(d.sockets).toHaveLength(0);
    expect(d.states.at(-1)).toEqual({ state: "upgrade" });
    expect(d.timers.size).toBe(0);
  }
});

test("Day origin, port mismatch and arbitrary URL parameters cannot initiate reads", () => {
  for (const host of ["http://127.0.0.1:8767", "http://wall-88.localhost:99", origin + ".invalid"]) {
    const d = display();
    watchWall({}, d.publish, { ...d.env, origin: host });
    expect(d.calls).toHaveLength(0);
  }
  const d = display();
  watchWall({ ...{ audience: "personal" }, view: "portfolio" }, d.publish, d.env);
  expect(d.calls).toHaveLength(0);
});

test("Wall reads are same-origin, read only and reconciled every 15 seconds with content-free changes", async () => {
  const d = display();
  const stop = watchWall({ view: "portfolio" }, d.publish, d.env);
  await settle();
  expect(d.calls.map(c => c.path)).toEqual([base + "capabilities", base + "snapshot?view=portfolio"]);
  expect(d.sockets[0].url).toBe("ws://wall-9988.localhost:9988" + base + "changes?view=portfolio");
  expect(d.states.at(-1)).toEqual({ state: "ready", snapshot: empty() });
  const socket = d.sockets[0].socket;
  socket.onmessage?.(new MessageEvent("message", { data: '{"work":"untrusted"}' }));
  expect(d.calls).toHaveLength(2);
  socket.onmessage?.(new MessageEvent("message", { data: "changed" }));
  await settle();
  expect(d.calls).toHaveLength(4);
  socket.onclose?.({ code: 1006 } as CloseEvent);
  d.advance(14999);
  expect(d.calls).toHaveLength(4);
  d.advance(1);
  await settle();
  expect(d.calls).toHaveLength(6);
  expect(d.sockets).toHaveLength(2);
  for (const { init } of d.calls) expect(init).toMatchObject({
    method: "GET", mode: "same-origin", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
  });
  stop();
  expect(d.timers.size).toBe(0);
});

test("abort-ignoring reads cannot restore content after cancellation, expiry, downgrade or revocation", async () => {
  for (const event of ["hide", "expiry", "policy", "downgrade"]) {
    const d = display();
    d.responses.push(async () => json(personal()));
    const deferred = Promise.withResolvers<Response>();
    d.responses.push(() => deferred.promise);
    const stop = watchWall({}, d.publish, d.env);
    await settle();
    expect(d.states.at(-1)?.state).toBe("ready");
    const socket = d.sockets[0].socket;
    const change = () => socket.onmessage?.(new MessageEvent("message", { data: "changed" }));
    change();
    await settle();
    const pending = d.calls.at(-1)!.init.signal!;
    change();
    if (event === "hide") stop();
    if (event === "expiry") d.advance(30000);
    if (event === "policy") d.responses.push(async () => new Response(null, { status: 401 }));
    if (event === "policy" || event === "downgrade") socket.onclose?.({ code: 1008 } as CloseEvent);
    if (event === "policy" || event === "downgrade") expect(d.states.at(-1)).toEqual({ state: "denied" });
    await settle();
    expect(pending.aborted).toBe(true);
    deferred.resolve(json(personal()));
    await settle();
    expect(d.states.at(-1)).toEqual(event === "hide" ? { state: "hidden" } :
      event === "downgrade" ? { state: "ready", snapshot: empty() } :
      { state: event === "expiry" ? "unavailable" : "denied" });
    stop();
  }
});

test("unavailable strategy is distinct from a ready empty portfolio", async () => {
  const d = display();
  d.responses.push(async () => json({ ...empty(), strategy: null }));
  const stop = watchWall({}, d.publish, d.env);
  await settle();
  expect(d.states.at(-1)).toEqual({ state: "ready", snapshot: { ...empty(), strategy: null } });
  stop();
});

test("malformed snapshots, leaked fields and dangling references fail closed", () => {
  expect(validWall(personal(), {}, start)).toBe(true);
  expect(validWall(empty(), {}, start)).toBe(true);
  expect(validWall(empty(), {}, start + 30000)).toBe(false);
  expect(validWall(empty(), { view: "current" }, start)).toBe(false);
  const invalid: ((s: WallSnapshot) => void)[] = [
    s => { s.expiresAt++; }, s => { s.observedAt++; }, s => { s.audience = "office"; },
    s => { s.panels.push({ ...s.panels[0], id: "missions" }); },
    s => { s.operational.now!.id = "missing"; },
    s => { Object.assign(s.operational, { transcript: "hidden" }); },
    s => { s.strategy!.links[0].to = "missing"; },
    s => { s.strategy!.links.push(s.strategy!.links[0]); },
    s => { s.strategy!.measurements[0].goal = "P1"; },
    s => { s.strategy!.rules[0].measurement = "missing"; },
    s => { s.strategy!.exceptions[0].ruleId = "missing"; },
    s => { s.strategy!.rollups[0].id = "missing"; },
    s => { s.strategy!.work[0].projects = ["G1"]; },
    s => { s.strategy!.work[0].id = "missing"; },
    s => { s.strategy!.work[0].kind = "meeting"; },
    s => { s.strategy!.work[0].kind = "run"; },
    s => { s.strategy!.records.push(s.strategy!.records[0]); },
  ];
  for (const change of invalid) {
    const result = personal();
    change(result);
    expect(validWall(result, {}, start)).toBe(false);
  }
});

test("errors and older releases replace the current snapshot without exposing error bodies", async () => {
  for (const [response, state] of [
    [new Response("private", { status: 401 }), "denied"],
    [new Response("private", { status: 403 }), "denied"],
    [new Response("private", { status: 503 }), "unavailable"],
    [json({ ...personal(), version: 2 }), "unavailable"],
    [json(empty(start - 1)), "unavailable"],
  ] as const) {
    const d = display();
    d.responses.push(async () => json(personal()), async () => response);
    const stop = watchWall({}, d.publish, d.env);
    await settle();
    expect(d.states.at(-1)?.state).toBe("ready");
    d.advance(15_000);
    await settle();
    expect(d.states.at(-1)).toEqual({ state });
    stop();
  }
});

test("a decision outside the horizon is independent of the work subset, with unique attention keys", () => {
  const release = personal();
  const strategy = release.strategy!;
  strategy.view = "current";
  release.operational.coverage.live = "ready";
  release.operational.liveWork = {
    version: 1, observedAt: start, spotlightRunId: null,
    sources: (["codex", "claude", "soma", "ranger", "cortex"] as const).map(source => ({ source, state: "ready" })),
    runs: [{ id: "R1", source: "soma", sessionId: "session", state: "waiting", waitingOn: "principal", attentionKey: "approval1" }],
  };
  strategy.needsYou.push({ id: "R1", kind: "run", title: "Review", attentionKey: "approval1" });
  expect(validWall(release, { view: "current" }, start)).toBe(true);
  strategy.needsYou[0].id = "missing";
  expect(validWall(release, { view: "current" }, start)).toBe(false);
  strategy.needsYou[0].id = "R1";
  strategy.needsYou[0].attentionKey = "unrelated";
  expect(validWall(release, { view: "current" }, start)).toBe(false);
  strategy.needsYou[0].attentionKey = "approval1";
  strategy.needsYou.push(strategy.needsYou[0]);
  expect(validWall(release, { view: "current" }, start)).toBe(false);
});

test("shared releases can include masked metric references without private readings", () => {
  const result = empty();
  result.audience = "office";
  const s = result.strategy!;
  s.records.push({
    id: "G1", title: "Quality", source: "soma", kind: "goal", assessment: "unknown",
    cadence: "monthly", overdue: false, lifecycle: "active",
  });
  s.totals.goal = 1;
  s.rollups.push({ id: "G1", projects: 0, goals: 0, work: 0 });
  s.measurements.push({ id: "m", goal: "G1", masked: true });
  expect(validWall(result, {}, start)).toBe(true);
  s.exceptions.push({ severity: "attention", reason: "stale", record: "G1", measurement: "m" });
  expect(validWall(result, {}, start)).toBe(false);
  s.exceptions = [];
  Object.assign(s.measurements[0], { value: 42 });
  expect(validWall(result, {}, start)).toBe(false);
});

test("any socket loss cancels the read and requires a new subscription before a fresh snapshot", async () => {
  for (const failure of ["close", "error"]) {
    const d = display(false);
    const pending = Promise.withResolvers<Response>();
    d.responses.push(async () => json(personal()), () => pending.promise);
    const stop = watchWall({}, d.publish, d.env);
    await settle();
    expect(d.calls.map(c => c.path)).toEqual([base + "capabilities"]);
    const socket = d.sockets[0].socket;
    socket.onopen?.(new Event("open"));
    await settle();
    expect(d.states.at(-1)?.state).toBe("ready");
    socket.onmessage?.(new MessageEvent("message", { data: "changed" }));
    await settle();
    const signal = d.calls.at(-1)!.init.signal!;
    if (failure === "close") socket.onclose?.({ code: 1006 } as CloseEvent);
    else socket.onerror?.(new Event("error"));
    expect(signal.aborted).toBe(true);
    expect(d.states.at(-1)).toEqual({ state: "unavailable" });
    pending.resolve(json(personal()));
    d.advance(15000);
    await settle();
    expect(d.states.at(-1)).toEqual({ state: "unavailable" });
    expect(d.calls.at(-1)?.path).toBe(base + "capabilities");
    d.sockets[1].socket.onopen?.(new Event("open"));
    await settle();
    expect(d.states.at(-1)).toEqual({ state: "ready", snapshot: empty(start + 15000) });
    stop();
  }
});

test("a delayed release cannot extend the lease beyond 30 seconds from request start", async () => {
  const d = display();
  const response = Promise.withResolvers<Response>();
  d.responses.push(() => response.promise, () => new Promise(() => {}));
  const stop = watchWall({}, d.publish, d.env);
  await settle();
  d.advance(5000);
  response.resolve(json(empty(start + 5000)));
  await settle();
  d.advance(10000);
  await settle();
  d.advance(14999);
  expect(d.states.at(-1)?.state).toBe("ready");
  d.advance(1);
  expect(d.states.at(-1)).toEqual({ state: "unavailable" });
  stop();
});

test("a shared layout may lose every panel, but hidden records cannot survive as counts", () => {
  const result = empty();
  result.panels = [];
  expect(validWall(result, {}, start)).toBe(true);
  const s = result.strategy!;
  s.totals.work = 1;
  expect(validWall(result, {}, start)).toBe(false);
  s.totals.work = 0;
  s.totals.project = 1;
  expect(validWall(result, {}, start)).toBe(false);
  s.records.push({
    id: "P1", title: "Service", source: "threva", kind: "project", assessment: "unknown",
    cadence: "weekly", overdue: false, lifecycle: "active",
  });
  s.rollups.push({ id: "P1", projects: 0, goals: 0, work: 0 });
  expect(validWall(result, {}, start)).toBe(true);
  for (const field of ["goals", "projects", "work"] as const) {
    s.rollups[0][field] = 1;
    expect(validWall(result, {}, start)).toBe(false);
    s.rollups[0][field] = 0;
  }
});

test("retired review links are rejected on attention, now, task and meeting rows", () => {
  const result = personal();
  const op = result.operational;
  op.needsYou.push({ kind: "decision", id: "D1", title: "Approve" });
  op.comingUp.push({ kind: "meeting", id: "M1", title: "Review", start, end: start + 60000 });
  expect(validWall(result, {}, start)).toBe(true);
  for (const item of [op.now!, ...op.comingUp, ...op.needsYou]) {
    const row = Object.assign(item, { review: "https://github.com/example/project/issues/1" });
    expect(validWall(result, {}, start)).toBe(false);
    Reflect.deleteProperty(row, "review");
  }
});

test("a slow socket handshake leaves the first snapshot a full reconciliation period", async () => {
  const d = display(false);
  const pending = Promise.withResolvers<Response>();
  d.responses.push(() => pending.promise);
  const stop = watchWall({}, d.publish, d.env);
  await settle();
  d.advance(14000);
  d.sockets[0].socket.onopen?.(new Event("open"));
  await settle();
  const signal = d.calls.at(-1)!.init.signal!;
  d.advance(14999);
  expect(signal.aborted).toBe(false);
  pending.resolve(json(empty(start + 14000)));
  await settle();
  expect(d.states.at(-1)?.state).toBe("ready");
  d.advance(1);
  await settle();
  expect(d.calls).toHaveLength(4);
  stop();
});

test("continuous changes leave active reads intact and queue only one trailing refresh", async () => {
  const d = display();
  const reads = [Promise.withResolvers<Response>(), Promise.withResolvers<Response>()];
  d.responses.push(...reads.map(read => () => read.promise));
  const stop = watchWall({}, d.publish, d.env);
  await settle();
  const socket = d.sockets[0].socket;
  for (const [index, read] of reads.entries()) {
    const signal = d.calls.at(-1)!.init.signal!;
    for (let n = 0; n < 10; n++) {
      socket.onmessage?.(new MessageEvent("message", { data: "changed" }));
      d.advance(100);
    }
    expect(signal.aborted).toBe(false);
    expect(d.calls).toHaveLength(2 * (index + 1));
    read.resolve(json(empty(d.env.now())));
    await settle();
    expect(d.states[index + 1]?.state).toBe("ready");
    expect(d.calls).toHaveLength(2 * (index + 2));
  }
  expect(d.states.map(row => row.state)).toEqual(["checking", "ready", "ready", "ready"]);
  stop();
});

test("an expired response reports unavailability, including when only the local deadline passed", async () => {
  for (const elapsed of [30000, 35000]) {
    const d = display();
    const pending = Promise.withResolvers<Response>();
    d.responses.push(() => pending.promise);
    const stop = watchWall({}, d.publish, d.env);
    await settle();
    d.env.now = () => start + elapsed;
    pending.resolve(json(empty(start + 5000)));
    await settle();
    expect(d.states.at(-1)).toEqual({ state: "unavailable" });
    stop();
  }
});

test("queued changes do not postpone the timeout of a stalled read", async () => {
  const d = display();
  const pending = Promise.withResolvers<Response>();
  d.responses.push(() => pending.promise);
  const stop = watchWall({}, d.publish, d.env);
  await settle();
  const signal = d.calls.at(-1)!.init.signal!;
  d.advance(14999);
  d.sockets[0].socket.onmessage?.(new MessageEvent("message", { data: "changed" }));
  expect(signal.aborted).toBe(false);
  d.advance(1);
  expect(signal.aborted).toBe(true);
  pending.resolve(json(personal()));
  await settle();
  expect(d.states.at(-1)).toEqual({ state: "ready", snapshot: empty(start + 15000) });
  expect(d.calls).toHaveLength(4);
  stop();
});

test("audience changes revalidate immediately and a denied handshake backs off", async () => {
  const d = display(false);
  const stop = watchWall({}, d.publish, d.env);
  await settle();
  d.sockets[0].socket.onopen?.(new Event("open"));
  await settle();
  d.sockets[0].socket.onclose?.({ code: 1008 } as CloseEvent);
  expect(d.states.at(-1)).toEqual({ state: "denied" });
  await settle();
  d.responses.push(async () => json({ ...empty(), audience: "office" }));
  d.sockets[1].socket.onopen?.(new Event("open"));
  await settle();
  expect(d.states.at(-1)).toEqual({ state: "ready", snapshot: { ...empty(), audience: "office" } });
  d.sockets[1].socket.onclose?.({ code: 1008 } as CloseEvent);
  await settle();
  d.sockets[2].socket.onerror?.(new Event("error"));
  await settle();
  expect(d.states.at(-1)).toEqual({ state: "denied" });
  expect(d.sockets).toHaveLength(3);
  d.advance(15000);
  await settle();
  expect(d.sockets).toHaveLength(4);
  stop();
});

test("portfolio reads use the display listener and negotiate both streams without private lookups", async () => {
  const d = display();
  const get = d.env.get;
  d.env.get = async (path, init) => {
    const response = await get(path, init);
    response.headers.set("X-Desk-Api-Version", "2.13.0");
    return response;
  };
  const stop = watchWall({ view: "portfolio" }, d.publish, d.env);
  await settle();
  expect(d.calls.map(c => c.path)).toEqual([base + "capabilities", base + "snapshot?view=portfolio"]);
  expect(new Headers(d.calls[1].init.headers).get("X-Desk-Portfolio")).toBe("1");
  expect(d.sockets[0].url).toEndWith("changes?view=portfolio&portfolio=1");
  stop();
});

test("a display rejects dangling links, cycles and extra private fields", () => {
  const row = { id: "P1", title: "Library", parent: null, contributesTo: [], attentionMinutes: 7 };
  const valid = (projects: unknown[]) => validWall({ ...empty(), portfolio: { version: 1, projects } }, {}, start);
  expect(valid([row])).toBe(true);
  expect(valid([{ ...row, parent: "P2" }])).toBe(false);
  expect(valid([{ ...row, parent: "P1" }])).toBe(false);
  expect(valid([{ ...row, costMinor: 77 }])).toBe(false);
  expect(valid([{ ...row, contributesTo: ["P2"] }])).toBe(false);
  const progress = { total: 2, completed: 1, unknown: 0, progress: 0.5 };
  const recent = { days: 7, delta: 0.5 };
  expect(valid([{ ...row, progress, trends: [recent, { days: 30, delta: -0.5 }] }])).toBe(true);
  expect(valid([{ ...row, progress, trends: [recent, { days: 7, delta: -0.5 }] }])).toBe(false);
});
