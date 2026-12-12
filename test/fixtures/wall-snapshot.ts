import type { WallSnapshot, WallState, watchWall } from "@desk/wall";
import type { LiveWorkSnapshot } from "@desk/types";
import { decisionSnapshot } from "./wall-live-work";

export function operational(liveWork: LiveWorkSnapshot | null = decisionSnapshot): WallSnapshot {
  return {
    version: 1, audience: "personal", observedAt: Date.now(), expiresAt: Date.now() + 30_000,
    panels: [
      { id: "needs-you", x: 0, y: 0, w: 4, h: 3 },
      { id: "now", x: 4, y: 0, w: 4, h: 3 },
      { id: "coming-up", x: 8, y: 0, w: 4, h: 3 },
      { id: "live-work", x: 0, y: 3, w: 12, h: 3 },
    ],
    strategy: null,
    operational: {
      coverage: { desk: "ready", studio: "ready", myDay: "ready", calendar: "ready", live: liveWork ? "ready" : "unavailable", placement: "unavailable" },
      needsYou: liveWork?.runs.some(run => run.id === "gamma") ? [{ kind: "run", id: "gamma", title: "Choose a layout" }] : [],
      now: null, comingUp: [], liveWork, placement: null,
    },
  };
}

export function feed() {
  let state: WallState = { state: "ready", snapshot: operational() };
  let send: ((next: WallState) => void) | undefined;
  const watch: typeof watchWall = (_, publish) => {
    send = publish;
    publish(state);
    return () => { send = undefined; publish({ state: "hidden" }); };
  };
  return {
    watch,
    seed(next: WallState) { state = next; },
    refresh() { send?.(state); },
    get active() { return !!send; },
  };
}
