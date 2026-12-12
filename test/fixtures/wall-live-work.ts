import type { LiveWorkSnapshot } from "@desk/types";

export const decisionSnapshot = {
  version: 1,
  observedAt: 10_000_000,
  sources: [
    { source: "codex", state: "ready" },
    { source: "claude", state: "unavailable" },
    { source: "soma", state: "ready" },
    { source: "ranger", state: "ready" },
    { source: "cortex", state: "ready" },
  ],
  spotlightRunId: "alpha",
  runs: [
    {
      id: "alpha", source: "codex", sessionId: "s0", projectId: "p1", project: "Demo",
      title: "Review layout", state: "working", lastEvidenceAt: 9_990_000, phase: "Verify", interacting: true,
      criteria: [
        { id: "a", label: "Opens", state: "passed", evidence: { summary: "Browser test passed" } },
        { id: "b", label: "Fits", state: "pending" },
        { id: "c", label: "Legacy layout", state: "dropped" },
        { id: "d", label: "Print", state: "deferred" },
      ],
    },
    {
      id: "beta", source: "soma", sessionId: "s1", projectId: "p1", project: "Demo",
      title: "Check sizing", state: "working", lastEvidenceAt: 9_980_000, parentRunId: "alpha",
      activity: "Checking both display sizes",
    },
    {
      id: "gamma", source: "ranger", sessionId: "s2", projectId: "p1", project: "Demo",
      title: "Choose a layout", state: "waiting", lastEvidenceAt: 9_100_000, waitingOn: "principal", attentionKey: "i:sample",
    },
    {
      id: "delta", source: "cortex", sessionId: "s3", projectId: "p1", project: "Demo",
      title: "Prepare preview", state: "dormant", lastEvidenceAt: 9_400_000,
    },
    {
      id: "epsilon", source: "cortex", sessionId: "s4", projectId: "p1", project: "Demo",
      title: "Verify sample", state: "completed", lastEvidenceAt: 9_520_000, endedAt: 9_520_000, outcome: "succeeded",
    },
  ],
} satisfies LiveWorkSnapshot;

export const readyEmptySnapshot: LiveWorkSnapshot = {
  ...decisionSnapshot,
  sources: decisionSnapshot.sources.map(({ source }) => ({ source, state: "ready" })),
  runs: [],
  spotlightRunId: null,
};

export const uncoveredSnapshot: LiveWorkSnapshot = {
  ...readyEmptySnapshot,
  sources: decisionSnapshot.sources.map(({ source }) => ({ source, state: "unavailable" })),
};

export const criteriaSnapshot: LiveWorkSnapshot = {
  ...decisionSnapshot,
  runs: [
    decisionSnapshot.runs[0],
    {
      ...decisionSnapshot.runs[1], phase: "Check",
      criteria: [{ id: "a", label: "Child fits", state: "passed", evidence: { summary: "Fits both displays" } }],
    },
    {
      ...decisionSnapshot.runs[2],
      criteria: [{
        id: "a", label: "Readable", state: "failed",
        evidence: { summary: "Contrast too low", href: "https://github.com/example/demo/issues/1" },
      }],
    },
  ],
};
