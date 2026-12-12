import { useEffect, useState } from "react";
import type { DeskClient } from "@desk/client";
import type { LiveWorkSnapshot } from "@desk/types";
import { POLL_MS } from "../queue/use-desk";

const READ_TIMEOUT_MS = 10_000;
const COALESCE_MS = 100;
type Reading = LiveWorkSnapshot | null | undefined;

function watch(client: DeskClient, publish: (value: Reading) => void) {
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

    function finish(value: Reading) {
      if (controller.signal.aborted) return;
      clearTimeout(timeout);
      pending = undefined;
      if (queued) {
        const elapsed = Math.max(0, Date.now() - started);
        if (elapsed >= COALESCE_MS) read();
        else trailing = setTimeout(read, COALESCE_MS - elapsed);
        return;
      }
      clearTimeout(stale);
      stale = undefined;
      publish(Date.now() < expires ? value : null);
    }

    void client.liveWork(controller.signal).then(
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
  const unsubscribe = client.subscribeLiveWork(invalidate);
  return () => {
    unsubscribe();
    clearInterval(poll);
    clearTimeout(stale);
    clearTimeout(trailing);
    cancel();
  };
}

export function useLiveWork(client: DeskClient): Reading {
  const [snapshot, setSnapshot] = useState<Reading>();
  useEffect(() => {
    let stop: (() => void) | undefined;
    function visibility() {
      if (document.hidden) {
        stop?.();
        stop = undefined;
        setSnapshot(undefined);
      } else {
        stop ??= watch(client, setSnapshot);
      }
    }
    setSnapshot(undefined);
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      stop?.();
    };
  }, [client]);
  return snapshot;
}
