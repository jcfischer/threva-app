import { expect, test } from "bun:test";
import type { Window as HappyWindow } from "happy-dom";
import { act } from "react";
import { createClient } from "@desk/client";
import { createMemoryClient, type ReplyOf } from "@desk/memory-client";
import { useLiveWork } from "../src/ui/wall/use-live-work";
import { useWallData } from "../src/ui/wall/use-wall-data";
import { mountDom } from "./fixtures/dom";
import { fakeClock } from "./fixtures/wall-clock";
import { decisionSnapshot, readyEmptySnapshot } from "./fixtures/wall-live-work";

const signal = { type: "desk.live-work.changed", version: 1 };
const empty = { ok: true, data: readyEmptySnapshot } as const;
const working = { ok: true, data: decisionSnapshot } as const;

class Socket {
  closed = false;
  onopen?: () => void;
  onmessage?: (event: { data: unknown }) => void;
  onerror?: () => void;
  onclose?: () => void;
  close() { this.closed = true; }
  change() { this.onmessage?.({ data: JSON.stringify(signal) }); }
}

function wall(includePanels = false) {
  const dom = mountDom();
  (window as unknown as HappyWindow).happyDOM.setURL("https://localhost:8790/?view=wall");
  const clock = fakeClock(0);
  const client = createMemoryClient();
  client.seed("liveWork", working);
  client.subscribeLiveWork = createClient().subscribeLiveWork;
  const sockets: Socket[] = [];
  const attempts: unknown[][] = [];
  let blocked = false;
  Object.defineProperty(window, "WebSocket", { value: class extends Socket {
    constructor(...args: unknown[]) {
      super();
      attempts.push(args);
      if (blocked) throw new Error("blocked");
      sockets.push(this);
    }
  } });
  let snapshot: ReturnType<typeof useLiveWork>;
  function Panels() { useWallData(client); return null; }
  function Probe() {
    snapshot = useLiveWork(client);
    return includePanels ? <Panels /> : null;
  }
  const unmount = () => act(async () => dom.root.render(null));
  return {
    client, sockets, attempts, clock, unmount,
    block: (value: boolean) => { blocked = value; },
    mount: () => act(async () => dom.root.render(<Probe />)),
    advance: (ms: number) => act(async () => clock.advance(ms)),
    hidden: (value: boolean) => act(async () => {
      Object.defineProperty(document, "hidden", { configurable: true, value });
      document.dispatchEvent(new window.Event("visibilitychange"));
    }),
    read: () => snapshot,
    reads: () => client.calls.filter(call => call.name === "liveWork"),
    async cleanup() {
      await unmount();
      clock.restore();
      await dom.cleanup();
    },
  };
}

test("only the scoped v1 content-free signal and socket open invalidate HTTP, with one read per burst", async () => {
  const w = wall();
  try {
    await w.mount();
    expect(w.attempts).toEqual([["wss://localhost:8790/ws/desk/live-work"]]);
    expect(w.read()).toEqual(decisionSnapshot);
    const [socket] = w.sockets;
    socket.onopen?.();
    await w.advance(100);
    expect(w.reads()).toHaveLength(2);
    for (const data of [
      "bad", "null", "[]", new Uint8Array(), JSON.stringify({ ...signal, version: 2 }),
      JSON.stringify({ ...signal, type: "other" }), JSON.stringify({ ...signal, payload: "extra" }),
    ]) socket.onmessage?.({ data });
    await w.advance(500);
    expect(w.reads()).toHaveLength(2);
    const late = Promise.withResolvers<ReplyOf<"liveWork">>();
    w.client.seed("liveWork", () => late.promise);
    socket.change();
    await w.advance(100);
    expect(w.reads()).toHaveLength(3);
    w.client.seed("liveWork", empty);
    for (let i = 0; i < 20; i++) socket.change();
    expect(w.reads()).toHaveLength(3);
    await act(async () => late.resolve(working));
    await w.advance(100);
    expect(w.read()).toEqual(readyEmptySnapshot);
    await w.advance(1000);
    expect(w.read()).toEqual(readyEmptySnapshot);
    expect(w.reads()).toHaveLength(4);
  } finally {
    await w.cleanup();
  }
});

test("dropped changes reconcile on the same 15 second cadence through repeated socket failures", async () => {
  const w = wall();
  try {
    await w.mount();
    w.client.seed("liveWork", empty);
    await w.advance(14_999);
    expect(w.read()).toEqual(decisionSnapshot);
    await w.advance(1);
    expect(w.read()).toEqual(readyEmptySnapshot);
    w.block(true);
    w.sockets[0].onerror?.();
    w.sockets[0].onclose?.();
    w.client.seed("liveWork", working);
    await w.advance(15_000);
    expect(w.read()).toEqual(decisionSnapshot);
    expect(w.attempts).toHaveLength(5);
    w.block(false);
    await w.advance(15_000);
    await w.advance(1000);
    for (const i of [1, 2]) {
      const socket = w.sockets[i];
      w.client.seed("liveWork", i === 1 ? empty : working);
      socket.onopen?.();
      await w.advance(100);
      expect(w.read()).toEqual(i === 1 ? readyEmptySnapshot : decisionSnapshot);
      socket.onclose?.();
      await w.advance(1000);
      expect(w.sockets).toHaveLength(i + 2);
    }
    w.sockets[3].onclose?.();
    await w.unmount();
    expect(w.clock.pending).toBe(0);
  } finally {
    await w.cleanup();
  }
});

test("missing, malformed and timed-out snapshots are unavailable while other Wall panels refresh independently", async () => {
  const w = wall(true);
  try {
    w.client.seed("liveWork", { ok: false, status: 404, message: null });
    await w.mount();
    expect(w.read()).toBeNull();
    w.client.seed("liveWork", working);
    w.sockets[0].change();
    await w.advance(100);
    expect(w.read()).toEqual(decisionSnapshot);
    w.client.seedOffContract("liveWork", { ok: true, data: { ...decisionSnapshot, version: 2 } });
    await w.advance(14_900);
    expect(w.read()).toBeNull();
    const late = Promise.withResolvers<ReplyOf<"liveWork">>();
    w.client.seed("liveWork", () => late.promise);
    await w.advance(15_000);
    await w.advance(10_000);
    expect((w.reads().at(-1)!.args[0] as AbortSignal).aborted).toBe(true);
    expect(w.read()).toBeNull();
    w.client.seed("liveWork", empty);
    await w.advance(5000);
    await act(async () => late.resolve(working));
    expect(w.read()).toEqual(readyEmptySnapshot);
    for (const name of ["desk", "studio", "myDay"]) {
      expect(w.client.calls.filter(call => call.name === name)).toHaveLength(4);
    }
  } finally {
    await w.cleanup();
  }
});

test("hide and unmount stop reads, sockets and timers and reveal checks afresh", async () => {
  const w = wall();
  try {
    await w.mount();
    const late = Promise.withResolvers<ReplyOf<"liveWork">>();
    w.client.seed("liveWork", () => late.promise);
    await w.advance(15_000);
    await w.hidden(true);
    expect(w.read()).toBeUndefined();
    expect((w.reads()[1].args[0] as AbortSignal).aborted).toBe(true);
    expect(w.sockets[0].closed).toBe(true);
    w.sockets[0].change();
    expect(w.clock.pending).toBe(0);
    await w.advance(60_000);
    expect(w.reads()).toHaveLength(2);
    await w.hidden(false);
    expect(w.sockets).toHaveLength(2);
    expect(w.read()).toBeUndefined();
    await w.unmount();
    expect((w.reads()[2].args[0] as AbortSignal).aborted).toBe(true);
    expect(w.sockets[1].closed).toBe(true);
    expect(w.clock.pending).toBe(0);
    w.client.seed("liveWork", empty);
    await w.mount();
    await act(async () => late.resolve(working));
    expect(w.read()).toEqual(readyEmptySnapshot);
    w.sockets[2].change();
    await w.unmount();
    expect(w.clock.pending).toBe(0);
  } finally {
    await w.cleanup();
  }
});

test("continuous changes suppress obsolete reads, clear stale work after ten seconds and recover after the burst", async () => {
  const w = wall();
  try {
    await w.mount();
    const reads = Array.from({ length: 7 }, () => Promise.withResolvers<ReplyOf<"liveWork">>());
    let index = 0;
    w.client.seed("liveWork", () => reads[index++].promise);
    await w.advance(15_000);
    for (let i = 0; i < 6; i++) {
      for (let tick = 0; tick < 20; tick++) {
        w.sockets[0].change();
        await w.advance(100);
      }
      expect(index).toBe(i + 1);
      await act(async () => reads[i].resolve(empty));
      expect(index).toBe(i + 2);
      if (i < 4) expect(w.read()).toEqual(decisionSnapshot);
      else expect(w.read()).toBeNull();
    }
    await act(async () => reads[6].resolve(empty));
    expect(w.read()).toEqual(readyEmptySnapshot);
  } finally {
    await w.cleanup();
  }
});

test("fast invalidated reads start at most once every 100 ms and publish after changes stop", async () => {
  const w = wall();
  try {
    await w.mount();
    const starts: number[] = [];
    w.client.seed("liveWork", () => {
      starts.push(Date.now());
      return new Promise(resolve => setTimeout(() => resolve(empty), 10));
    });
    for (let i = 0; i < 200; i++) {
      w.sockets[0].change();
      await w.advance(5);
    }
    expect(starts).toEqual([100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]);
    expect(w.read()).toEqual(decisionSnapshot);
    await w.advance(10);
    expect(w.read()).toEqual(readyEmptySnapshot);
  } finally {
    await w.cleanup();
  }
});
