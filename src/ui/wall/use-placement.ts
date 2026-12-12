import { useEffect, useState } from "react";
import type { PlacementSnapshot } from "@desk/types";

const MAX_AGE_MS = 5 * 60_000;

function ageSamples(snapshot: PlacementSnapshot, now: number) {
  const elapsed = now - snapshot.observedAt;
  let next = snapshot.observedAt + MAX_AGE_MS;
  const observations = snapshot.observations.map(row => {
    const targets = row.targets.map(({ ageMs, validUntil, ...target }) => {
      if (ageMs === undefined || validUntil === undefined || now >= validUntil) return target;
      next = Math.min(next, validUntil, now + 1_000);
      return { ...target, ageMs: ageMs + elapsed, validUntil };
    });
    if (!row.budget) return { ...row, targets };
    const { validUntil, resetsAt } = row.budget;
    const ageMs = row.budget.ageMs + elapsed;
    if (row.budget.freshness === "expired" || now >= validUntil) return { ...row, targets, budget: { freshness: "expired" as const, ageMs, validUntil, resetsAt } };
    next = Math.min(next, validUntil, now + 1_000);
    return { ...row, targets, budget: { ...row.budget, ageMs } };
  });
  return { next, data: { ...snapshot, observations } };
}

export function usePlacement(snapshot: PlacementSnapshot | null): PlacementSnapshot | null {
  const [, tick] = useState(0);
  const now = Date.now();
  const reading = snapshot?.coverage === "ready" && snapshot.observedAt <= now && now - snapshot.observedAt < MAX_AGE_MS
    ? ageSamples(snapshot, now) : null;
  const next = reading?.next;
  useEffect(() => {
    if (!next) return;
    const timer = setTimeout(() => { tick(n => n + 1); }, Math.max(0, next - Date.now()));
    return () => { clearTimeout(timer); };
  }, [next]);
  return reading?.data ?? null;
}
