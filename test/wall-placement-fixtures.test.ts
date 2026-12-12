import { expect, test } from "bun:test";
import { liveWorkResult } from "@desk/live-work";
import { placementScenario, scenarios } from "./fixtures/wall-placement";

test("the six placement samples replay against strict Live work with only matching identities", () => {
  expect(scenarios).toHaveLength(6);
  for (const name of scenarios) {
    const { live, placement } = placementScenario(name, Date.UTC(2026, 11, 12, 10));
    expect(liveWorkResult({ ok: true, data: live }).ok).toBe(true);
    expect(placement.observedAt).toBe(live.observedAt);
    expect(placement.observations[0].state).toBe(name);
    expect(live.runs).toHaveLength(name === "assigned" ? 2 : name === "refused" ? 0 : 1);
    for (const row of placement.observations) {
      if (name === "refused") {
        expect(row).not.toHaveProperty("sessionId");
        expect(row).not.toHaveProperty("runId");
      } else {
        expect(live.runs.filter(run => run.id === row.runId && run.sessionId === row.sessionId)).toHaveLength(1);
      }
    }
  }
});
