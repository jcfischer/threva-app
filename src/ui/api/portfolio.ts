import type { DeskApiRouteTypes } from "@the-metafactory/cortex/desk-api";
import type { Fetch, Result } from "./client";
import type { RequestId } from "./request-id";
import { arrayOf, id, object, time, oneOf, optional } from "./validation";

import { shape, date, text } from "./wall-strategy";

const path = "/api/desk/wall/v1/catalog";
export type Catalog = DeskApiRouteTypes[`GET ${typeof path}`]["response"];
type Edit = DeskApiRouteTypes[`POST ${typeof path}`]["request"];
export type Change = Edit["change"];
export type Observation = Catalog["history"][number]["input"];
export type Entry = Catalog["records"][number];

const bool = (v: unknown) => typeof v === "boolean";
const instant = (v: unknown) => text(v) && date(v.slice(0, 10)) && v.endsWith("Z") && Number.isFinite(Date.parse(v));
const positive = (v: unknown) => time(v) && v > 0;
const nonnegative = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;
const warning = { "at-risk": true, "off-track": true } as const;
const rule = shape({ id, unit: text, threshold: Number.isFinite, tolerance: nonnegative, graceHours: time, signal: oneOf(warning) });
const inputs = {
  schedule: shape({ type: oneOf({ schedule: true }), once: optional(date), cadence: optional(oneOf({ weekly: true, monthly: true, quarterly: true })) }),
  review: shape({ type: oneOf({ review: true }), at: instant }),
  assessment: shape({ type: oneOf({ assessment: true }), at: instant, status: v => v === null || oneOf({ ...warning, "on-track": true })(v) }),
  metric: shape({ type: oneOf({ metric: true }), measurement: id, direction: oneOf({ higher: true, lower: true }),
    baselineAt: optional(instant), sensor: optional(shape({ name: id, freshHours: positive, overrideHours: optional(positive) })) }),
  sample: shape({ type: oneOf({ sample: true }), at: instant, measurement: id, value: Number.isFinite, unit: text }),
  availability: shape({ type: oneOf({ availability: true }), at: instant, measurement: id, available: bool }),
  rule: shape({ type: oneOf({ rule: true }), measurement: id, confirmed: v => v === true, rule: v => v === null || rule(v) }),
} satisfies Record<Observation["type"], (v: unknown) => boolean>;
const share = arrayOf(oneOf({ public: true, office: true }));
const edge = { from: id, to: id, share, primary: bool, weight: optional(nonnegative) };
const base = { id, share, title: text };
const states = { active: true, draft: true, paused: true } as const;
const project = shape({ ...base, kind: oneOf({ project: true }), source: oneOf({ threva: true }),
  lifecycle: oneOf({ ...states, completed: true, archived: true }) });
const objective = shape({ ...base, kind: oneOf({ mission: true, goal: true }), source: oneOf({ soma: true }),
  lifecycle: oneOf({ ...states, unknown: true, dropped: true, achieved: true }) });
const ready = oneOf({ ready: true, unavailable: true });
const catalog = shape<Catalog>({
  version: v => typeof v === "string" && /^[a-f0-9]{64}$/.test(v),
  revision: time,
  coverage: shape({ goals: ready, missions: ready, projects: ready }),
  records: arrayOf(v => project(v) || objective(v)),
  assignments: arrayOf(shape(edge)),
  links: arrayOf(shape({ ...edge, origin: oneOf({ native: true, confirmed: true }) })),
  publications: arrayOf(shape({ id, share, active: bool })),
  memberships: arrayOf(shape({ id, share, active: bool, goal: id })),
  history: arrayOf(shape({ id, input: v => object(v) && typeof v.type === "string" &&
    Object.hasOwn(inputs, v.type) && inputs[v.type as Observation["type"]](v) })),
});

export function portfolioClient(send: Fetch) {
  async function request(init: RequestInit): Promise<Result<Catalog>> {
    try {
      const response = await send(path, { ...init, cache: "no-store", mode: "same-origin", redirect: "error" });
      if (!response.ok) return { ok: false, status: response.status, message: null };
      const data: unknown = await response.json();
      if (catalog(data)) return { ok: true, data };
    } catch (error) {
      if (!(error instanceof Error)) throw error;
    }
    return { ok: false, status: 0, message: null };
  }
  return {
    read: () => request({ method: "GET" }),
    write: (edit: Edit, requestId: RequestId) => request({
      method: "POST", headers: { "content-type": "application/json", "X-Request-Id": requestId },
      body: JSON.stringify(edit),
    }),
  };
}
