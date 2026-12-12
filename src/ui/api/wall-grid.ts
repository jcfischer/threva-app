import type { WallPanelId, WallRectangle, WallSnapshot } from "@the-metafactory/cortex/desk-api";
import { oneOf, time } from "./validation";
import { shape } from "./wall-strategy";

export type { WallPanelId, WallRectangle };
const shared = { missions: true, goals: true, projects: true, exceptions: true } as const;
const panels = {
  "needs-you": true, now: true, "coming-up": true, "live-work": true, ...shared,
} satisfies Record<WallPanelId, true>;
export const panelIds = Object.keys(panels) as WallPanelId[];
export const rectangle = shape<WallRectangle>({ id: oneOf(panels), x: time, y: time, w: time, h: time });

export function fitsSnapshotAudience(audience: WallSnapshot["audience"], id: WallPanelId) {
  return audience === "personal" || Object.hasOwn(shared, id);
}

export function byPosition(a: WallRectangle, b: WallRectangle) {
  return a.y - b.y || a.x - b.x;
}

export function gridError(rows: WallRectangle[]) {
  if (!rows.length) return "empty";
  for (const [i, p] of rows.entries()) {
    if (!rectangle(p) || p.w < 3 || p.h < 2 || p.x + p.w > 12 || p.y + p.h > 6) return "bounds";
    for (const q of rows.slice(0, i)) {
      if (q.id === p.id || byPosition(q, p) >= 0 ||
        (q.y + q.h > p.y && q.x + q.w > p.x && p.x + p.w > q.x)) return "overlap";
    }
  }
}

export function firstSpace(rows: WallRectangle[], id: WallPanelId) {
  for (let y = 0; y <= 4; y++) {
    for (let x = 0; x <= 9; x++) {
      const next = [...rows, { id, x, y, w: 3, h: 2 }].sort(byPosition);
      if (!gridError(next)) return next;
    }
  }
}
