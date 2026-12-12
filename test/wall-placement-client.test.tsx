import { expect, test } from "bun:test";
import { act } from "react";
import { createClient } from "@desk/client";
import { createMemoryClient, type ReplyOf } from "@desk/memory-client";
import { useLiveWork, usePlacement } from "../src/ui/wall/use-live-work";
import { mountDom } from "./fixtures/dom";
import { fakeClock } from "./fixtures/wall-clock";
import { placementLive, placementScenario, placementSnapshot, scenarios } from "./fixtures/wall-placement";

test("the placement wire admits released facts only, with coherent evidence and identities", async () => {
  const client = createMemoryClient();
  for (const name of scenarios) {
    const data = placementScenario(name).placement;
    client.seed("placement", { ok: true, data });
    expect(await client.placement()).toEqual({ ok: true, data });
  }
  const [first, second] = placementSnapshot.observations;
  for (const changes of [
    { version: 2 }, { path: "/private" }, { coverage: "unavailable" },
    { observations: [first, { ...second, sessionId: first.sessionId }] },
    { observations: [first, { ...second, runId: first.runId }] },
    { observations: [first, { ...second, requestId: first.requestId }] },
    ...[
      { state: "verified", receipt: "validated", adopted: true }, { state: "verified", adopted: true, verified: true },
      { state: "cancelled", verified: true }, { state: "awaiting-verification" }, { state: "failed" },
      { targets: [] }, { targets: [{ decision: "selected", alias: "ssh://private" }] },
      { targets: [{ decision: "selected", ageMs: 1 }] }, { targets: [{ decision: "selected", reason: "busy" }] },
      { targets: [{ decision: "selected" }, { decision: "refused", reason: "private" }] },
      { budget: { ...first.budget, freshness: "expired" } }, { budget: { ...first.budget, spentUsd: Infinity } },
      { sessionId: undefined }, { attentionKey: "unchecked" }, { requestId: "private/path" }, { revision: "private" },
    ].map(fields => ({ observations: [{ ...first, ...fields }] })),
  ]) {
    client.seedOffContract("placement", { ok: true, data: { ...placementSnapshot, ...changes } });
    expect(await client.placement()).toEqual({ ok: false, message: null, status: 200 });
  }
  client.seed("placement", { ok: false, message: "private", status: 403 });
  expect(await client.placement()).toEqual({ ok: false, message: null, status: 403 });
});

test("one socket refreshes both reads, with independent expiration, denial, ordering and visibility", async () => {
  const dom = mountDom();
  const now = placementSnapshot.observedAt;
  const clock = fakeClock(now);
  const client = createMemoryClient();
  client.seed("liveWork", { ok: true, data: placementLive });
  const data = structuredClone(placementSnapshot);
  const first = data.observations[0];
  first.targets[0].validUntil = now + 1_300;
  if (first.budget) first.budget.validUntil = now + 1_800;
  client.seed("placement", { ok: true, data });
  let subscriptions = 0;
  let change = () => {};
  client.subscribeLiveWork = notify => {
    subscriptions++;
    change = notify;
    return () => { subscriptions--; };
  };
  let placement: ReturnType<typeof usePlacement>;
  let live: ReturnType<typeof useLiveWork>;
  function Probe() {
    live = useLiveWork(client);
    placement = usePlacement(client);
    return null;
  }
  const read = () => placement;
  const advance = (ms: number) => act(async () => clock.advance(ms));
  const refresh = () => { change(); return advance(100); };
  const hide = (hidden: boolean) => act(async () => {
    Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
    document.dispatchEvent(new window.Event("visibilitychange"));
  });
  try {
    await act(async () => dom.root.render(<Probe />));
    expect(subscriptions).toBe(1);
    expect(read()).toEqual(data);
    await advance(1_000);
    expect(read()?.observations[0].targets[0].ageMs).toBe(31_000);
    await advance(300);
    expect(read()?.observations[0].targets[0]).toEqual({ alias: "Atlas", decision: "selected" });
    await advance(500);
    expect(read()?.observations[0].budget?.freshness).toBe("expired");
    expect(read()?.observations[0].budget).not.toHaveProperty("spentUsd");
    client.seed("placement", { ok: false, message: "denied", status: 403 });
    await refresh();
    expect(read()).toBeNull();
    expect(live).toEqual(placementLive);
    client.seed("placement", { ok: true, data: placementScenario("assigned", now - 1).placement });
    await refresh();
    expect(read()).toBeNull();
    client.seed("placement", { ok: true, data });
    await refresh();
    expect(read()).toBeNull();
    const deferred = Promise.withResolvers<ReplyOf<"placement">>();
    client.seed("placement", () => deferred.promise);
    await refresh();
    change();
    const current = placementScenario("cancelled", Date.now()).placement;
    client.seed("placement", { ok: true, data: current });
    await act(async () => deferred.resolve({ ok: true, data: placementScenario("verified", Date.now()).placement }));
    expect(read()).toBeNull();
    await advance(100);
    expect(read()?.observations[0].state).toBe("cancelled");
    await hide(true);
    expect(read()).toBeUndefined();
    expect(subscriptions).toBe(0);
    expect(clock.pending).toBe(0);
    await hide(false);
    expect(subscriptions).toBe(1);
    expect(read()?.observations[0].state).toBe("cancelled");
    client.seed("placement", { ok: true, data: { ...data, coverage: "unavailable", observations: [], observedAt: Date.now() + 1 } });
    await advance(15_000);
    expect(read()).toBeNull();
    expect(live).toEqual(placementLive);
    client.seed("placement", { ok: true, data: placementScenario("assigned", Date.now() + 500).placement });
    await refresh();
    expect(read()).toBeNull();
    const ready = placementScenario("assigned", Date.now()).placement;
    client.seed("placement", { ok: true, data: ready });
    await refresh();
    expect(read()?.coverage).toBe("ready");
    await advance(300_000);
    expect(read()).toBeNull();
  } finally {
    await act(async () => dom.root.render(null));
    clock.restore();
    await dom.cleanup();
  }
});

test("placement GET never caches or follows redirects and discards late or denied responses", async () => {
  const controller = new AbortController();
  let reads = 0;
  const client = createClient(async (_path, init) => {
    reads++;
    expect(init?.cache).toBe("no-store");
    expect(init?.redirect).toBe("error");
    expect(init?.signal).toBe(controller.signal);
    controller.abort();
    return Response.json(placementSnapshot);
  });
  expect(await client.placement(controller.signal)).toEqual({ ok: false, message: null, status: 0 });
  expect(await client.placement(controller.signal)).toEqual({ ok: false, message: null, status: 0 });
  expect(reads).toBe(1);
  for (const status of [401, 403, 404]) {
    const denied = createClient(async () => Response.json({ error: "private" }, { status }));
    expect(await denied.placement()).toEqual({ ok: false, message: null, status });
  }
});

test("a disconnected placement with an expired budget needs no one-second redraw", async () => {
  const dom = mountDom();
  const { placement } = placementScenario("disconnected");
  const clock = fakeClock(placement.observedAt);
  const client = createMemoryClient();
  client.seed("placement", { ok: true, data: placement });
  let renders = 0;
  function Probe() {
    const reading = usePlacement(client);
    if (reading) renders++;
    return null;
  }
  try {
    await act(async () => dom.root.render(<Probe />));
    expect(renders).toBe(1);
    await act(async () => clock.advance(1_000));
    expect(renders).toBe(1);
  } finally {
    await dom.cleanup();
    clock.restore();
  }
});
