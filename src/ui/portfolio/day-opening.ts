import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { DeskClient, Result } from "@desk/client";
import type { OutcomeTrendRequest } from "@desk/outcome-trend";
import { newRequestId } from "@desk/request-id";

interface Visit {
  day: string | null;
}

async function retryTransient<T>(operation: () => Promise<Result<T>>) {
  const result = await operation();
  return !result.ok && (result.status === 0 || result.status >= 500) ? operation() : result;
}

function recordOpening(trend: DeskClient["trend"], openingId: string, expectedVersion: string) {
  const requestId = newRequestId();
  const input: OutcomeTrendRequest = { approved: true, expectedVersion, action: { kind: "open", openingId } };
  return retryTransient(() => trend.write(input, requestId));
}

async function recordVisit(trend: DeskClient["trend"], visit: Visit, isCurrent: () => boolean) {
  const current = await retryTransient(() => trend.read());
  if (!current.ok) return false;
  if (visit.day === current.data.day) return true;
  visit.day = current.data.day;
  if (!current.data.canRecord) return true;

  const openingId = newRequestId();
  const result = await recordOpening(trend, openingId, current.data.version);
  if (result.ok || result.status !== 409 || !isCurrent()) return result.ok;
  const fresh = await retryTransient(() => trend.read());
  if (!fresh.ok || !fresh.data.canRecord || fresh.data.day !== current.data.day || !isCurrent()) return false;
  return (await recordOpening(trend, openingId, fresh.data.version)).ok;
}

function subscribeVisibility(refresh: () => void) {
  document.addEventListener("visibilitychange", refresh);
  return () => { document.removeEventListener("visibilitychange", refresh); };
}

export function useDayOpening(trend: DeskClient["trend"], selectedDay: boolean, visibleDay: boolean) {
  const visible = useSyncExternalStore(subscribeVisibility, () => !document.hidden, () => false);
  const wasVisible = useRef(false);
  const active = useRef<Visit | null>(null);
  const pending = useRef(Promise.resolve());
  const [unconfirmed, warn] = useState(false);
  useEffect(() => {
    const resumed = visible && !wasVisible.current;
    if (!visible || visibleDay) wasVisible.current = visible;
    if (!selectedDay) {
      active.current = null;
      return;
    }
    if (!visible || !visibleDay || (active.current !== null && !resumed)) return;

    const visit = active.current ?? { day: null };
    active.current = visit;
    pending.current = pending.current.then(async () => {
      if (!await recordVisit(trend, visit, () => active.current === visit)) warn(true);
    });
  }, [trend, selectedDay, visibleDay, visible]);
  return { pending, unconfirmed };
}
