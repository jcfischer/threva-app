import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { act } from "react";
import type { Result } from "@desk/client";
import { createMemoryClient } from "@desk/memory-client";
import type { StudioAct, StudioDraft } from "@desk/types";
import { QueueContext } from "../src/ui/cards/act";
import { useStudioAct } from "../src/ui/studio/act";
import { mountDom, type MountedDom } from "./fixtures/dom";

type Thread = "a" | "b";
type Outcome = "ok" | "lost" | "conflict";
type Step =
  | { kind: "show"; thread: Thread }
  | { kind: "read"; index: number; ok: boolean }
  | { kind: "click"; thread: Thread }
  | { kind: "reply"; outcome: Outcome }
  | { kind: "edit" };

export type Mode = "topic" | "shared";

interface Read { thread: Thread; value: string; showing: number; at: number; settle: (result: Result<StudioDraft>) => void; done: boolean; outcome?: string | null }
interface Click { thread: Thread; showing: number; at: number; conflict: string | null }
interface Send { click: Click; revision: string | null; requestId: string; identity: string; settle: (result: Result<{ message?: string }>) => void }

const park = (thread: Thread): StudioAct => ({ act: "park", thread });
const drain = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const flush = () => act(drain);

class World {
  readonly client = createMemoryClient();
  cortex: Record<Thread, number> = { a: 1, b: 1 };
  served: Record<Thread, Set<string>> = { a: new Set(), b: new Set() };
  shown: Thread | null = null;
  showing = 0;
  time = 0;
  shows = 0;
  edits = 0;
  reads: Read[] = [];
  conflicts: { showing: number; clickShowing: number; value: string }[] = [];
  sends: Send[] = [];
  inFlight: Send | null = null;
  clicked: Click | null = null;
  lastSettled: { identity: string; requestId: string; outcome: Outcome } | null = null;
  seenIds = new Set<string>();
  violations: string[] = [];
  run: ((studio: StudioAct) => Promise<Result<unknown>>) | null = null;

  constructor(readonly mode: Mode) {
    this.client.seed("studio.draft", (slug: string) => new Promise<Result<StudioDraft>>((settle) => {
      const thread = slug as Thread;
      this.reads.push({ thread, value: this.revision(thread), showing: this.showing, at: this.time, settle, done: false });
    }));
    this.client.seed("studio.act", (body: StudioAct, requestId: string) => new Promise<Result<{ message?: string }>>((settle) => {
      const click = this.clicked;
      if (!click) { this.violations.push("a studio act was sent with no click behind it"); return; }
      this.clicked = null;
      const send: Send = { click, revision: "draftRevision" in body ? body.draftRevision ?? null : null, requestId, identity: JSON.stringify(park(click.thread)), settle };
      this.check(send);
      this.sends.push(send);
      this.inFlight = send;
    }));
  }

  revision(thread: Thread): string {
    const value = `${thread}${this.cortex[thread]}`;
    this.served[thread].add(value);
    return value;
  }

  expected(click: Click): string | null {
    if (click.conflict !== null) return click.conflict;
    const read = this.reads.find((r) => r.showing === click.showing && r.thread === click.thread && r.at < click.at);
    return read?.outcome ?? null;
  }

  check(send: Send) {
    const { click } = send;
    if (this.inFlight) this.violations.push(`two park requests were in flight at once (${this.inFlight.click.thread} and ${click.thread})`);
    if (send.revision !== null && !this.served[click.thread].has(send.revision))
      this.violations.push(`park ${click.thread} carried revision ${send.revision}, which Cortex never served for ${click.thread}`);
    if (this.mode === "topic") {
      const want = this.expected(click);
      if (send.revision !== want) this.violations.push(`park ${click.thread} carried revision ${send.revision ?? "none"}, but the topic as shown had ${want ?? "none"}`);
    }
    const retry = this.lastSettled?.identity === send.identity && this.lastSettled.outcome === "lost";
    if (retry && send.requestId !== this.lastSettled?.requestId) this.violations.push(`the retry of park ${click.thread} after a lost reply sent a new request id`);
    if (!retry && this.seenIds.has(send.requestId)) this.violations.push(`park ${click.thread} reused request id ${send.requestId} although it is not a retry`);
    this.seenIds.add(send.requestId);
  }

  enabled(): Step[] {
    const steps: Step[] = [];
    const threads: Thread[] = ["a", "b"];
    if (this.mode === "topic" && this.shows < 3) for (const thread of threads) if (thread !== this.shown) steps.push({ kind: "show", thread });
    this.reads.forEach((read, index) => { if (!read.done) steps.push({ kind: "read", index, ok: true }, { kind: "read", index, ok: false }); });
    if (this.mode === "topic") { if (this.shown) steps.push({ kind: "click", thread: this.shown }); }
    else for (const thread of threads) steps.push({ kind: "click", thread });
    if (this.inFlight) for (const outcome of ["ok", "lost", "conflict"] as const) steps.push({ kind: "reply", outcome });
    if (this.edits < 1) steps.push({ kind: "edit" });
    return steps;
  }

  async apply(step: Step, render: (thread: Thread | null) => Promise<void>) {
    this.time++;
    switch (step.kind) {
      case "show":
        this.shown = step.thread;
        this.showing++;
        this.shows++;
        await render(step.thread);
        break;
      case "read": {
        const read = this.reads[step.index];
        read.done = true;
        read.outcome = step.ok ? read.value : null;
        read.settle(step.ok ? { ok: true, data: { text: "", revision: read.value, editable: true } } : { ok: false, message: null, status: 503 });
        break;
      }
      case "click": {
        const conflict = [...this.conflicts].reverse().find((c) => c.showing === this.showing && c.clickShowing === this.showing)?.value ?? null;
        const click: Click = { thread: step.thread, showing: this.showing, at: this.time, conflict };
        const run = this.run!;
        const sendsBefore = this.sends.length;
        const busy = this.inFlight !== null || this.clicked !== null;
        if (!busy) this.clicked = click;
        await act(async () => { void run(park(step.thread)); await drain(); });
        if (busy && this.sends.length !== sendsBefore) this.violations.push(`a click on ${step.thread} while an act was in flight sent a second request`);
        break;
      }
      case "reply": {
        const send = this.inFlight!;
        this.inFlight = null;
        const thread = send.click.thread;
        const result: Result<{ message?: string }> =
          step.outcome === "ok" ? { ok: true, data: {} }
          : step.outcome === "lost" ? { ok: false, message: null, status: 0 }
          : { ok: false, message: "The draft changed.", status: 409, body: { text: "", revision: this.revision(thread) } };
        if (step.outcome === "conflict" && !result.ok) this.conflicts.push({ showing: this.showing, clickShowing: send.click.showing, value: (result.body as { revision: string }).revision });
        this.lastSettled = { identity: send.identity, requestId: send.requestId, outcome: step.outcome };
        send.settle(result);
        break;
      }
      case "edit":
        this.edits++;
        this.cortex[this.shown ?? "a"]++;
        break;
    }
    await flush();
  }
}

const describeStep = (step: Step): string =>
  step.kind === "show" ? `the user opens topic ${step.thread}`
  : step.kind === "read" ? `draft read #${step.index + 1} ${step.ok ? "returns" : "fails"}`
  : step.kind === "click" ? `the user parks ${step.thread}`
  : step.kind === "reply" ? `Cortex answers the park: ${step.outcome === "ok" ? "parked" : step.outcome === "lost" ? "no reply (status 0)" : "409, the draft changed"}`
  : "someone else edits the shown draft";

export interface Exploration { runs: number; counterexample: { steps: string[]; violations: string[] } | null }

let dom: MountedDom;
let generation = 0;

async function replay(mode: Mode, steps: Step[]): Promise<World> {
  const world = new World(mode);
  const key = ++generation;
  function Harness({ thread }: { thread: Thread | null }) {
    world.run = useStudioAct(mode === "topic" ? thread : null).run;
    return null;
  }
  const render = (thread: Thread | null) =>
    act(async () => dom.root.render(<QueueContext.Provider key={key} value={{ client: world.client, refresh: () => {} }}><Harness thread={thread} /></QueueContext.Provider>));
  if (mode === "topic") { world.shown = "a"; world.showing = 1; world.shows = 1; }
  await render(world.shown);
  await flush();
  for (const step of steps) {
    await world.apply(step, render);
    if (world.violations.length > 0) break;
  }
  return world;
}

export async function explore(mode: Mode, depth: number): Promise<Exploration> {
  let runs = 0;
  async function visit(prefix: Step[], bound: number): Promise<Exploration["counterexample"]> {
    const world = await replay(mode, prefix);
    runs++;
    if (world.violations.length > 0) return { steps: prefix.map(describeStep), violations: world.violations };
    if (prefix.length === bound) return null;
    for (const step of world.enabled()) {
      const found = await visit([...prefix, step], bound);
      if (found) return found;
    }
    return null;
  }
  for (let bound = 1; bound <= depth; bound++) {
    const counterexample = await visit([], bound);
    if (counterexample) return { counterexample, runs };
  }
  return { counterexample: null, runs };
}

const DEPTH = Number(process.env.ACT_MODEL_DEPTH ?? 7);

beforeAll(() => { dom = mountDom(); });
afterAll(async () => { await dom.cleanup(); });

describe("Studio act lifecycle, every order of events up to the bound", () => {
  test.each(["topic", "shared"] as const)("%s hook: no stale or foreign revision, one request in flight, retries keep their id", async (mode) => {
    const result = await explore(mode, DEPTH);
    expect(result.counterexample).toBeNull();
    expect(result.runs).toBeGreaterThan(100);
  }, 120_000);
});
