import type { DeskApiRouteTypes } from "@the-metafactory/cortex/desk-api";
import { sameDeskApiMajor } from "./desk-version";
import { hasFields, object } from "./validation";
import { MAX_WALL_LEASE_MS, validWall } from "./wall-snapshot";
import { wallQuery } from "./wall-strategy";

const paths = {
  capabilities: "/api/desk/wall/v1/capabilities",
  snapshot: "/api/desk/wall/v1/snapshot",
  changes: "/api/desk/wall/v1/changes",
} as const;
type Get<Path extends string> = DeskApiRouteTypes[`GET ${Path}` & keyof DeskApiRouteTypes];
export type WallSelection = Get<typeof paths.snapshot>["selection"];
export type WallSnapshot = Get<typeof paths.snapshot>["response"];

export type WallState =
  | { state: "ready"; snapshot: WallSnapshot }
  | { state: "checking" | "upgrade" | "denied" | "unavailable" | "hidden" };

const version: Get<typeof paths.capabilities>["response"]["version"] = 1;
const changed: Get<typeof paths.changes>["frame"] = "changed";
const reconcile = 15_000;

export function wallOrigin(origin: string) {
  const match = /^http:\/\/wall-([1-9]\d{0,4})\.localhost(?::([1-9]\d{0,4}))?$/.exec(origin);
  return !!match && match[1] === (match.at(2) ?? "80") && Number(match[1]) <= 65535;
}

interface Environment {
  origin: string;
  get: (path: string, init: RequestInit) => Promise<Response>;
  connect: (url: string) => WebSocket;
  after: (fn: () => void, ms: number) => () => void;
  now: () => number;
}

function browser(): Environment {
  return {
    origin: window.location.origin,
    get: (path, init) => window.fetch(path, init),
    connect: url => new window.WebSocket(url),
    after(fn, ms) {
      const timer = window.setTimeout(fn, ms);
      return () => { window.clearTimeout(timer); };
    },
    now: Date.now,
  };
}

export function compatible(response: Response) {
  const api = response.headers.get("X-Desk-Api-Version");
  return !!api && /^\d+\.\d+\.\d+$/.test(api) && sameDeskApiMajor(api) &&
    response.headers.get("content-type")?.split(";")[0] === "application/json";
}

export function watchWall(selection: WallSelection, publish: (state: WallState) => void, env = browser()) {
  const query = { ...selection };
  const checked = wallQuery(query);
  const suffix = checked ?? "";
  let projects = false;
  let stopped = false;
  let pendingChange = false;
  let reauthorizing = false;
  let request: AbortController | undefined;
  let socket: WebSocket | undefined;
  let cancelPoll: (() => void) | undefined;
  let cancelLease: (() => void) | undefined;
  let last = 0;

  function clear(state: Exclude<WallState["state"], "ready">) {
    pendingChange = false;
    request?.abort();
    request = undefined;
    cancelLease?.();
    cancelPoll?.();
    const previous = socket;
    socket = undefined;
    previous?.close();
    publish({ state });
  }

  function retry(state: "unavailable" | "denied") {
    clear(reauthorizing ? "denied" : state);
    if (!stopped) cancelPoll = env.after(refresh, reconcile);
  }

  function listen(signal: AbortSignal): Promise<void> {
    if (socket?.readyState === WebSocket.OPEN) return Promise.resolve();
    const previous = socket;
    socket = undefined;
    previous?.close();
    const current = env.connect(env.origin.replace(/^http:/, "ws:") + paths.changes + suffix + (projects ? (suffix ? "&" : "?") + "portfolio=1" : ""));
    socket = current;
    current.onmessage = event => {
      if (socket !== current || event.data !== changed) return;
      if (request) pendingChange = true;
      else refresh();
    };
    current.onclose = event => {
      if (socket !== current) return;
      if (event.code !== 1008) { retry("unavailable"); return; }
      if (reauthorizing) { retry("denied"); return; }
      reauthorizing = true;
      clear("denied");
      refresh();
    };
    current.onerror = () => {
      if (socket === current) retry("unavailable");
    };
    return new Promise((resolve, reject) => {
      const abort = () => { reject(new Error("Wall connection cancelled")); };
      signal.addEventListener("abort", abort, { once: true });
      current.onopen = () => {
        if (signal.aborted || socket !== current) return;
        signal.removeEventListener("abort", abort);
        cancelPoll?.();
        cancelPoll = env.after(refresh, reconcile);
        resolve();
      };
    });
  }

  async function read(signal: AbortSignal) {
    const init: RequestInit = {
      method: "GET", mode: "same-origin", cache: "no-store",
      redirect: "error", referrerPolicy: "no-referrer", signal,
    };
    const support = await env.get(paths.capabilities, init);
    signal.throwIfAborted();
    if (support.status === 401 || support.status === 403) { retry("denied"); return; }
    if (support.status >= 500 || support.status === 429) { retry("unavailable"); return; }
    const body: unknown = support.status === 200 && compatible(support) ? await support.json() : null;
    signal.throwIfAborted();
    if (!object(body) || !hasFields(body, { version: v => v === version })) { clear("upgrade"); return; }
    projects = Number(support.headers.get("X-Desk-Api-Version")?.split(".")[1]) >= 13;
    await listen(signal);
    signal.throwIfAborted();
    const started = env.now();
    const response = await env.get(paths.snapshot + suffix, projects ? { ...init, headers: { "X-Desk-Portfolio": "1" } } : init);
    signal.throwIfAborted();
    if (response.status === 401 || response.status === 403) { retry("denied"); return; }
    if (response.status !== 200 || !compatible(response)) { retry("unavailable"); return; }
    const release: unknown = await response.json();
    signal.throwIfAborted();
    if (!validWall(release, query, env.now()) || release.observedAt < last) { retry("unavailable"); return; }
    if (socket?.readyState !== WebSocket.OPEN) { retry("unavailable"); return; }
    const remaining = Math.min(release.expiresAt, started + MAX_WALL_LEASE_MS) - env.now();
    if (remaining <= 0) { retry("unavailable"); return; }
    reauthorizing = false;
    last = release.observedAt;
    cancelLease?.();
    cancelLease = env.after(() => { retry("unavailable"); }, remaining);
    publish({ state: "ready", snapshot: release });
    if (signal.aborted) return;
    request = undefined;
    if (pendingChange) refresh();
  }

  function refresh() {
    if (stopped) return;
    pendingChange = false;
    cancelPoll?.();
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    cancelPoll = env.after(refresh, reconcile);
    void read(signal).catch(() => {
      if (!signal.aborted) retry("unavailable");
    });
  }

  if (!wallOrigin(env.origin)) clear("upgrade");
  else if (checked === null) clear("unavailable");
  else {
    publish({ state: "checking" });
    refresh();
  }
  return () => {
    stopped = true;
    clear("hidden");
  };
}
