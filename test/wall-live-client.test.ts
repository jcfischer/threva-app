import { expect, test } from "bun:test";
import { createClient } from "@desk/client";
import { createMemoryClient } from "@desk/memory-client";
import { decisionSnapshot, readyEmptySnapshot, uncoveredSnapshot } from "./fixtures/wall-live-work";

const unavailable = (status: number) => ({ ok: false as const, status, message: null });

for (const [name, data] of Object.entries({
  "decision example with partial coverage": decisionSnapshot,
  "ready sources without runs": readyEmptySnapshot,
  "supported route without coverage": uncoveredSnapshot,
})) {
  test(`passes through ${name} in both clients`, async () => {
    const expected = { ok: true as const, data };
    const controller = new AbortController();
    const http = createClient(async (_path, init) => {
      expect(init?.method ?? "GET").toBe("GET");
      expect(init?.body).toBeUndefined();
      expect(init?.signal).toBe(controller.signal);
      expect(init?.cache).toBe("no-store");
      return Response.json(data);
    });
    const memory = createMemoryClient();
    memory.seed("liveWork", expected);
    expect(await http.liveWork(controller.signal)).toEqual(expected);
    expect(await memory.liveWork(controller.signal)).toEqual(expected);
    expect(memory.calls).toEqual([{ name: "liveWork", args: [controller.signal] }]);
  });
}

const [parent, child, wait, dormant, completed] = decisionSnapshot.runs;
const others = [wait, dormant, completed];
const repeatedCriterion = { id: "a", label: "Opens", state: "pending" };
const withRuns = (...runs: unknown[]) => ({ ...decisionSnapshot, runs });

const malformed = {
  "snapshot version": { ...decisionSnapshot, version: 2 },
  "snapshot shape": { ...decisionSnapshot, observedAt: "10000000" },
  "missing source": { ...decisionSnapshot, sources: decisionSnapshot.sources.slice(1) },
  "duplicate source": { ...readyEmptySnapshot, sources: [readyEmptySnapshot.sources[1], ...readyEmptySnapshot.sources.slice(1)] },
  "unknown coverage": { ...decisionSnapshot, sources: decisionSnapshot.sources.map(row => row.source === "claude" ? { ...row, state: "idle" } : row) },
  "duplicate run": withRuns(parent, parent, child, ...others),
  "invalid session identifier": withRuns({ ...parent, sessionId: " /path " }, child, ...others),
  "invalid run identifier": withRuns(parent, child, wait, { ...dormant, id: "" }, completed),
  "invalid project identifier": withRuns({ ...parent, projectId: "with spaces" }, child, ...others),
  "dangling parent": withRuns(parent, { ...child, parentRunId: "missing" }, ...others),
  "cyclic parents": withRuns({ ...parent, parentRunId: "beta" }, child, ...others),
  "self parent": withRuns({ ...parent, parentRunId: "alpha" }, child, ...others),
  "dangling spotlight": { ...decisionSnapshot, spotlightRunId: "missing" },
  "nonworking spotlight": { ...decisionSnapshot, spotlightRunId: "gamma" },
  "active run from unavailable source": withRuns({ ...parent, source: "claude" }, child, ...others),
  "working without evidence timestamp": withRuns({ ...parent, lastEvidenceAt: undefined }, child, ...others),
  "waiting without target": withRuns(parent, child, { id: "wait", source: "ranger", sessionId: "s2", state: "waiting" }),
  "future start": withRuns(parent, child, wait, { ...dormant, startedAt: 10_000_001 }, completed),
  "future activity evidence": withRuns({ ...parent, lastEvidenceAt: 10_000_001 }, child, ...others),
  "activity before start": withRuns({ ...parent, startedAt: 9_990_001 }, child, ...others),
  "future completion": withRuns(parent, child, wait, dormant, { ...completed, endedAt: 10_000_001 }),
  "completion before start": withRuns(parent, child, wait, dormant, { ...completed, lastEvidenceAt: undefined, startedAt: 9_520_001 }),
  "activity after completion": withRuns(parent, child, wait, dormant, { ...completed, lastEvidenceAt: 9_520_001 }),
  "attention key with spaces": withRuns(parent, child, { ...wait, attentionKey: "waiting for you" }, dormant, completed),
  "attention key with a filesystem path": withRuns(parent, child, { ...wait, attentionKey: "ranger:../local#1" }, dormant, completed),
  "scoped Ranger key for another wait target": withRuns(parent, child, { ...wait, waitingOn: "other", attentionKey: "ranger:demo/repo#1" }, dormant, completed),
  "attention key over 256 characters": withRuns(parent, child, { ...wait, attentionKey: "a".repeat(257) }, dormant, completed),
  "title over 512 characters": withRuns({ ...parent, title: "a".repeat(513) }, child, ...others),
  "evidence link over 2048 characters": withRuns({
    ...parent, criteria: [{
      ...repeatedCriterion,
      state: "passed",
      evidence: { summary: "Browser test passed", href: `https://github.com/demo/${"a".repeat(2048)}/pull/1` },
    }],
  }, child, ...others),
  "snapshot over 2048 items counting sources and nested lists": withRuns({
    ...parent, criteria: [{ ...repeatedCriterion }],
    toolLabels: Array(2035).fill("Check"),
    fileBasenames: ["demo.txt"],
    milestones: ["Review complete", "Ready to verify"],
  }, child, ...others),
  "completed without outcome": withRuns(parent, child, { id: "done", source: "cortex", sessionId: "s3", state: "completed", endedAt: 9_500_000 }),
  "unknown criterion state": withRuns({ ...parent, criteria: [{ id: "a", label: "Opens", state: "ready" }] }, child, ...others),
  "passed without evidence": withRuns({ ...parent, criteria: [{ id: "a", label: "Opens", state: "passed" }] }, child, ...others),
  "duplicate criterion id": withRuns({ ...parent, criteria: [repeatedCriterion, repeatedCriterion] }, child, ...others),
  "unsafe session destination": withRuns({ ...parent, openSession: "javascript:alert(1)" }, child, ...others),
  "unreleased run field": withRuns({ ...parent, transcript: "synthetic test only" }, child, ...others),
};

for (const [name, data] of Object.entries(malformed)) {
  test(`rejects ${name} in both clients`, async () => {
    const http = createClient(async () => Response.json(data));
    const memory = createMemoryClient();
    memory.seedOffContract("liveWork", { ok: true, data });
    expect(await http.liveWork()).toEqual(unavailable(200));
    expect(await memory.liveWork()).toEqual(unavailable(200));
  });
}

test("accepts scoped Ranger attention keys for principal waits", async () => {
  for (const attentionKey of ["ranger:demo/repo#1", "ranger:github:github.com/demo/repo#1", "ranger:gitlab:forge.example.invalid/release.tools/group/demo#9"]) {
    const data = { ...decisionSnapshot, runs: [parent, child, { ...wait, attentionKey }, dormant, completed] };
    const http = createClient(async () => Response.json(data));
    const memory = createMemoryClient();
    memory.seed("liveWork", { ok: true, data });
    expect(await http.liveWork()).toEqual({ ok: true, data });
    expect(await memory.liveWork()).toEqual({ ok: true, data });
  }
});

test("treats access denial, server failure, invalid JSON and network failure as unavailable", async () => {
  for (const status of [401, 403, 503]) {
    const client = createClient(async () => Response.json({ error: "synthetic error detail" }, { status }));
    expect(await client.liveWork()).toEqual(unavailable(status));
  }
  expect(await createClient(async () => new Response("invalid JSON")).liveWork()).toEqual(unavailable(200));
  expect(await createClient(async () => { throw new TypeError("offline"); }).liveWork()).toEqual(unavailable(0));
  expect(await createMemoryClient().liveWork()).toEqual(unavailable(0));
});

test("does not make an already cancelled read or return a snapshot after cancellation", async () => {
  let requests = 0;
  const controller = new AbortController();
  const client = createClient(async () => {
    requests += 1;
    controller.abort();
    return Response.json(decisionSnapshot);
  });
  expect(await client.liveWork(controller.signal)).toEqual(unavailable(0));
  expect(await client.liveWork(controller.signal)).toEqual(unavailable(0));
  expect(requests).toBe(1);

  const memory = createMemoryClient();
  const memoryController = new AbortController();
  memory.seed("liveWork", signal => {
    expect(signal).toBe(memoryController.signal);
    memoryController.abort();
    return { ok: true, data: decisionSnapshot };
  });
  expect(await memory.liveWork(memoryController.signal)).toEqual(unavailable(0));
  expect(await memory.liveWork(memoryController.signal)).toEqual(unavailable(0));
  expect(memory.calls).toHaveLength(1);
});
