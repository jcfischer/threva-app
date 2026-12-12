import { useEffect, useState } from "react";
import type { DeskClient, Result } from "@desk/client";
import type { LiveWorkSnapshot, PlacementSnapshot } from "@desk/types";
import { POLL_MS } from "../queue/use-desk";

const READ_TIMEOUT_MS = 10_000;
const COALESCE_MS = 100;
type Reading<T> = T | null | undefined;
type Publish<T> = (value: T | null) => void;

const sockets = new WeakMap<DeskClient, { listeners: Set<() => void>; close: () => void }>();

function subscribe(client: DeskClient, invalidate: () => void) {
  let socket = sockets.get(client);
  if (!socket) {
    const listeners = new Set<() => void>();
    const close = client.subscribeLiveWork(() => { for (const listener of listeners) listener(); });
    socket = { listeners, close };
    sockets.set(client, socket);
  }
  socket.listeners.add(invalidate);
  return () => {
    socket.listeners.delete(invalidate);
    if (!socket.listeners.size) {
      sockets.delete(client);
      socket.close();
    }
  };
}

function watch<T>(client: DeskClient, request: (signal: AbortSignal) => Promise<Result<T>>, publish: Publish<T>) {
  let queued = false;
  let pending: AbortController | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let stale: ReturnType<typeof setTimeout> | undefined;
  let trailing: ReturnType<typeof setTimeout> | undefined;

  function cancel() {
    clearTimeout(timeout);
    pending?.abort();
    pending = undefined;
  }

  function read() {
    clearTimeout(trailing);
    trailing = undefined;
    queued = false;
    cancel();
    const controller = new AbortController();
    pending = controller;
    const started = Date.now();
    const expires = started + READ_TIMEOUT_MS;
    timeout = setTimeout(() => {
      finish(null);
      controller.abort();
    }, READ_TIMEOUT_MS);

    function finish(value: T | null) {
      if (controller.signal.aborted) return;
      clearTimeout(timeout);
      pending = undefined;
      if (queued) {
        if (value === null) publish(null);
        const elapsed = Math.max(0, Date.now() - started);
        if (elapsed >= COALESCE_MS) read();
        else trailing = setTimeout(read, COALESCE_MS - elapsed);
        return;
      }
      clearTimeout(stale);
      stale = undefined;
      publish(Date.now() < expires ? value : null);
    }

    void request(controller.signal).then(
      result => { finish(result.ok ? result.data : null); },
      () => { finish(null); },
    );
  }

  function invalidate() {
    stale ??= setTimeout(() => { publish(null); }, READ_TIMEOUT_MS);
    if (trailing !== undefined) return;
    if (pending) {
      queued = true;
      return;
    }
    trailing = setTimeout(read, COALESCE_MS);
  }

  read();
  const poll = setInterval(read, POLL_MS);
  const unsubscribe = subscribe(client, invalidate);
  return () => {
    unsubscribe();
    clearInterval(poll);
    clearTimeout(stale);
    clearTimeout(trailing);
    cancel();
  };
}

type Monitor<T> = (client: DeskClient, publish: Publish<T>) => () => () => void;

function useReading<T>(client: DeskClient, monitor: Monitor<T>): Reading<T> {
  const [snapshot, setSnapshot] = useState<Reading<T>>();
  useEffect(() => {
    const start = monitor(client, setSnapshot);
    let stop: (() => void) | undefined;
    function visibility() {
      if (document.hidden) {
        stop?.();
        stop = undefined;
        setSnapshot(undefined);
      } else {
        stop ??= start();
      }
    }
    setSnapshot(undefined);
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      stop?.();
    };
  }, [client, monitor]);
  return snapshot;
}

const monitorLive: Monitor<LiveWorkSnapshot> = (client, publish) => () => watch(client, signal => client.liveWork(signal), publish);

export function useLiveWork(client: DeskClient) {
  return useReading(client, monitorLive);
}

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

const monitorPlacement: Monitor<PlacementSnapshot> = (client, publish) => {
  let latest = -1;
  let lost = false;
  return () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    function update(snapshot: PlacementSnapshot | null) {
      clearTimeout(timer);
      const now = Date.now();
      const prior = latest;
      if (snapshot && snapshot.observedAt <= now) latest = Math.max(latest, snapshot.observedAt);
      if (snapshot?.coverage !== "ready" || latest > now || snapshot.observedAt !== latest ||
          now - latest >= MAX_AGE_MS || (lost && latest === prior)) {
        lost = true;
        publish(null);
        return;
      }
      lost = false;
      const { data, next } = ageSamples(snapshot, now);
      publish(data);
      timer = setTimeout(() => { update(snapshot); }, next - now);
    }
    const stop = watch(client, signal => client.placement(signal), update);
    return () => {
      clearTimeout(timer);
      stop();
    };
  };
};

export function usePlacement(client: DeskClient) {
  return useReading(client, monitorPlacement);
}
