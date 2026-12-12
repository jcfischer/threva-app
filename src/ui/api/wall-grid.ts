import type { WallPanelId, WallRectangle, WallSnapshot } from "@the-metafactory/cortex/desk-api";
import { oneOf, time } from "./validation";
import { shape } from "./wall-strategy";

export type { WallPanelId, WallRectangle };
export const grid = { columns: 12, rows: 6, minWidth: 3, minHeight: 2 } as const;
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
    if (!rectangle(p) || p.w < grid.minWidth || p.h < grid.minHeight ||
      p.x + p.w > grid.columns || p.y + p.h > grid.rows) return "bounds";
    for (const q of rows.slice(0, i)) {
      if (q.id === p.id || byPosition(q, p) >= 0 ||
        (q.y + q.h > p.y && q.x + q.w > p.x && p.x + p.w > q.x)) return "overlap";
    }
  }
}

export function firstSpace(rows: WallRectangle[], id: WallPanelId) {
  for (let y = 0; y <= grid.rows - grid.minHeight; y++) {
    for (let x = 0; x <= grid.columns - grid.minWidth; x++) {
      const next = [...rows, { id, x, y, w: grid.minWidth, h: grid.minHeight }].sort(byPosition);
      if (!gridError(next)) return next;
    }
  }
}
