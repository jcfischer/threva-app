import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { DeskClient, Result } from "@desk/client";
import type { DeskView, MyDayRead, StudioList } from "@desk/types";
import { localDate } from "../day/earlier";
import { POLL_MS } from "../queue/use-desk";

const READ_TIMEOUT_MS = 10_000;
const CLOCK_MS = 1000;

type Source<T> =
  | { status: "checking" | "unavailable"; data: null; lastSuccess: number | null }
  | { status: "ready"; data: T; lastSuccess: number };

const CHECKING = { status: "checking", data: null, lastSuccess: null } as const;

function pollSource<T>(
  read: (signal: AbortSignal) => Promise<Result<T>>,
  set: Dispatch<SetStateAction<Source<T>>>,
  current: (data: T) => boolean = () => true,
) {
  let pending: {
    controller: AbortController;
    timeout: ReturnType<typeof setTimeout>;
    expires: number;
    fail: () => void;
  } | undefined;

  function cancel() {
    if (!pending) return;
    const { controller, timeout } = pending;
    pending = undefined;
    clearTimeout(timeout);
    controller.abort();
  }

  function poll() {
    if (pending) {
      if (Date.now() < pending.expires) return;
      pending.fail();
    }
    const controller = new AbortController();
    const isCurrent = () => pending?.controller === controller;
    function fail() {
      if (!isCurrent()) return;
      cancel();
      set(previous => ({ status: "unavailable", data: null, lastSuccess: previous.lastSuccess }));
    }
    const expires = Date.now() + READ_TIMEOUT_MS;
    const timeout = setTimeout(fail, READ_TIMEOUT_MS);
    pending = { controller, timeout, expires, fail };
    void (async () => {
      try {
        const result = await read(controller.signal);
        if (!isCurrent()) return;
        if (!result.ok || !current(result.data) || Date.now() >= expires) {
          fail();
          return;
        }
        clearTimeout(timeout);
        pending = undefined;
        set({ status: "ready", data: result.data, lastSuccess: Date.now() });
      } catch {
        fail();
      }
    })();
  }

  return { poll, cancel };
}

export function useWallData(client: DeskClient) {
  const [desk, setDesk] = useState<Source<DeskView>>(CHECKING);
  const [studio, setStudio] = useState<Source<StudioList>>(CHECKING);
  const [myDay, setMyDay] = useState<Source<MyDayRead>>(CHECKING);

  useEffect(() => {
    let date = localDate(Date.now());
    let lastPoll = -Infinity;
    const day = pollSource(signal => client.myDay(signal), setMyDay, data => data.date === localDate(Date.now()));
    const sources = [
      pollSource(signal => client.desk(signal), setDesk),
      pollSource(signal => client.studio(signal), setStudio),
      day,
    ];

    function refresh(force = false) {
      const now = Date.now();
      const today = localDate(now);
      if (date !== today) {
        date = today;
        day.cancel();
        setMyDay(previous => ({ ...CHECKING, lastSuccess: previous.lastSuccess }));
      } else if (now >= lastPoll && now - lastPoll < (force ? CLOCK_MS : POLL_MS)) {
        return;
      }
      lastPoll = now;
      for (const source of sources) source.poll();
    }

    function wake() { refresh(true); }
    function visibility() { if (!document.hidden) wake(); }
    setDesk(CHECKING);
    setStudio(CHECKING);
    setMyDay(CHECKING);
    refresh();
    const timer = setInterval(refresh, CLOCK_MS);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", wake);
    window.addEventListener("online", wake);
    window.addEventListener("pageshow", wake);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("pageshow", wake);
      for (const source of sources) source.cancel();
    };
  }, [client]);

  return { desk, studio, myDay };
}
