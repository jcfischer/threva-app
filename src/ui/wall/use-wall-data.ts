import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { DeskClient, Result } from "@desk/client";
import type { DeskView, MyDayRead, StudioList } from "@desk/types";
import { localDate } from "../day/earlier";
import { POLL_MS } from "../queue/use-desk";

const READ_TIMEOUT_MS = 10_000;
const CLOCK_MS = 1000;

export type Source<T> =
  | { status: "checking" | "unavailable"; data: null; lastSuccess: number | null }
  | { status: "ready"; data: T; lastSuccess: number };

const CHECKING = { status: "checking", data: null, lastSuccess: null } as const;

export function pollSource<T>(
  read: (signal: AbortSignal) => Promise<Result<T>>,
  set: Dispatch<SetStateAction<Source<T>>>,
  current: (data: T) => boolean = () => true,
) {
  let lastPoll = -Infinity;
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

  function poll(now: number, minimumGap: number) {
    if (now >= lastPoll && now - lastPoll < minimumGap) return;
    if (pending) {
      if (now >= lastPoll && now < pending.expires) return;
      pending.fail();
    }
    lastPoll = now;
    const controller = new AbortController();
    const isCurrent = () => pending?.controller === controller;
    function fail() {
      if (!isCurrent()) return;
      cancel();
      set(previous => ({ status: "unavailable", data: null, lastSuccess: previous.lastSuccess }));
    }
    const expires = now + READ_TIMEOUT_MS;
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
    const day = pollSource(signal => client.myDay(signal), setMyDay, data => data.date === localDate(Date.now()));
    const schedule = pollSource(signal => client.desk(signal), setDesk, () => date === localDate(Date.now()));
    const sources = [
      schedule,
      pollSource(signal => client.studio(signal), setStudio),
      day,
    ];

    function refresh(force = false) {
      if (document.hidden) return;
      const now = Date.now();
      const today = localDate(now);
      const changedDay = date !== today;
      if (changedDay) {
        date = today;
        schedule.cancel();
        setDesk(previous => ({ ...CHECKING, lastSuccess: previous.lastSuccess }));
        day.cancel();
        setMyDay(previous => ({ ...CHECKING, lastSuccess: previous.lastSuccess }));
      }
      const gap = changedDay ? 0 : force ? CLOCK_MS : POLL_MS;
      for (const source of sources) source.poll(now, gap);
    }

    function wake() { refresh(true); }
    setDesk(CHECKING);
    setStudio(CHECKING);
    setMyDay(CHECKING);
    refresh();
    const timer = setInterval(refresh, CLOCK_MS);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("online", wake);
    window.addEventListener("pageshow", wake);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("pageshow", wake);
      for (const source of sources) source.cancel();
    };
  }, [client]);

  return { desk, studio, myDay };
}

export type WallReadings = ReturnType<typeof useWallData>;
