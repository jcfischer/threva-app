import { useEffect, useRef, useSyncExternalStore } from "react";
import type { DeskClient } from "@desk/client";
import type { OutcomeTrendRequest } from "@desk/outcome-trend";
import { newRequestId } from "@desk/request-id";

async function recordOpening(trend: DeskClient["trend"], openingId: string, expectedVersion: string) {
  const requestId = newRequestId();
  const input: OutcomeTrendRequest = { approved: true, expectedVersion, action: { kind: "open", openingId } };
  const saved = await trend.write(input, requestId);
  return !saved.ok && (saved.status === 0 || saved.status >= 500) ? trend.write(input, requestId) : saved;
}

function subscribeVisibility(refresh: () => void) {
  document.addEventListener("visibilitychange", refresh);
  return () => { document.removeEventListener("visibilitychange", refresh); };
}

export function useDayOpening(trend: DeskClient["trend"], selectedDay: boolean, visibleDay: boolean) {
  const visible = useSyncExternalStore(subscribeVisibility, () => !document.hidden, () => false);
  const activeOpening = useRef<string | null>(null);
  const pending = useRef(Promise.resolve());
  useEffect(() => {
    if (!selectedDay) {
      activeOpening.current = null;
      return;
    }
    if (!visible || !visibleDay || activeOpening.current !== null) return;

    const openingId = newRequestId();
    activeOpening.current = openingId;
    pending.current = pending.current.then(async () => {
      const current = await trend.read();
      if (!current.ok || !current.data.canRecord) return;
      const result = await recordOpening(trend, openingId, current.data.version);
      if (!result.ok && result.status === 409 && activeOpening.current === openingId) {
        const fresh = await trend.read();
        if (fresh.ok && fresh.data.canRecord && fresh.data.day === current.data.day && activeOpening.current === openingId) {
          await recordOpening(trend, openingId, fresh.data.version);
        }
      }
    });
  }, [trend, selectedDay, visibleDay, visible]);
  return pending;
}
