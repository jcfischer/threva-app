import type { LiveWorkRun, LiveWorkSnapshot, PlacementObservation, PlacementSnapshot } from "@desk/types";
import { readyEmptySnapshot } from "./wall-live-work";

export const scenarios = ["assigned", "refused", "disconnected", "awaiting-verification", "cancelled", "verified"] as const;
type Scenario = (typeof scenarios)[number];

export function placementScenario(name: Scenario, now = readyEmptySnapshot.observedAt): {
  live: LiveWorkSnapshot;
  placement: PlacementSnapshot;
} {
  const runs: LiveWorkRun[] = [];
  const observations: PlacementObservation[] = [];
  if (name === "refused") {
    observations.push({
      requestId: "request-none", mode: "auto", state: name, receipt: "unknown",
      targets: [
        { alias: "Atlas", decision: "refused", reason: "busy" },
        { alias: "Birch", decision: "refused", reason: "excluded" },
        { alias: "Cedar", decision: "refused", reason: "stale" },
      ],
    });
  } else {
    const done = name === "verified" || name === "cancelled";
    const waiting = name === "awaiting-verification";
    const lost = name === "disconnected";
    const primary = { id: "alpha", sessionId: "s0", source: "ranger", projectId: "p1", project: "Demo", title: "Review layout", lastEvidenceAt: now - 10_000 } as const;
    runs.push(done
      ? { ...primary, state: "completed", endedAt: now - 5_000, outcome: name === "cancelled" ? "cancelled" : "succeeded" }
      : lost ? { ...primary, state: "dormant" }
      : waiting ? { ...primary, state: "waiting", waitingOn: "other" }
      : { ...primary, state: "working" });
    observations.push({
      requestId: "request-first", runId: primary.id, sessionId: primary.sessionId, state: name, mode: "auto",
      receipt: done || waiting ? "validated" : "unknown",
      targets: [
        { alias: "Atlas", decision: "selected", ...(!lost && { ageMs: 30_000, validUntil: now + 90_000 }) },
        { alias: "Cedar", decision: "refused", reason: lost ? "expired" : "busy" },
      ],
      ...(name === "assigned" && {
        slot: "held", budget: { freshness: "fresh", spentUsd: 12, limitUsd: 30, ageMs: 60_000, validUntil: now + 240_000, resetsAt: now + 86_400_000 },
      }),
      ...(lost && { budget: { freshness: "expired", ageMs: 420_000, validUntil: now - 120_000, resetsAt: now + 86_400_000 } }),
      ...(name === "cancelled" && { cleanup: "pending" }),
      ...(name === "verified" && { adopted: true, verified: true, cleanup: "confirmed", slot: "released" }),
    });
    if (name === "assigned") {
      runs.push({ id: "beta", sessionId: "s1", source: "ranger", projectId: "p1", project: "Demo", title: "Check sizing", state: "working", lastEvidenceAt: now - 20_000 });
      observations.push({
        requestId: "request-second", runId: "beta", sessionId: "s1", mode: "named", state: name,
        receipt: "unknown", slot: "held", targets: [{ alias: "Birch", decision: "selected", ageMs: 10_000, validUntil: now + 80_000 }],
      });
    }
  }
  return {
    live: { ...readyEmptySnapshot, runs, observedAt: now, spotlightRunId: name === "assigned" ? "alpha" : null },
    placement: { version: 1, observedAt: now, coverage: "ready", observations },
  };
}

export const { live: placementLive, placement: placementSnapshot } = placementScenario("assigned");

export function emptyPlacement(observedAt = Date.now()): PlacementSnapshot {
  return { version: 1, coverage: "ready", observedAt, observations: [] };
}
