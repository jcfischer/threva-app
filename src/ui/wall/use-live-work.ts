import { useEffect, useState } from "react";
import type { DeskClient } from "@desk/client";
import type { LiveWorkSnapshot } from "@desk/types";
import { pollSource, type Source } from "./use-wall-data";

const POLL_MS = 15_000;

export function useLiveWork(client: DeskClient): LiveWorkSnapshot | null | undefined {
  const [read, setRead] = useState<Source<LiveWorkSnapshot>>({ status: "checking", data: null, lastSuccess: null });
  useEffect(() => {
    const source = pollSource(signal => client.liveWork(signal), setRead);
    function refresh() {
      if (!document.hidden) source.poll(Date.now(), 0);
    }
    refresh();
    const timer = setInterval(refresh, POLL_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      source.cancel();
    };
  }, [client]);
  return read.status === "checking" ? undefined : read.data;
}
