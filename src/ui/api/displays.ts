import type { RequestId } from "./request-id";
import type { DeskApiRouteTypes } from "@the-metafactory/cortex/desk-api";
import { arrayOf, hasFields, id, object, oneOf, time, validChallenge, type Fields } from "./validation";
import { compatible, wallOrigin } from "./wall";

const path = "/api/desk/wall/v1/displays";
export type Displays = DeskApiRouteTypes[`GET ${typeof path}`]["response"];
export type Display = Displays["displays"][number];
export type Audience = Display["audience"];
type Post = DeskApiRouteTypes[`POST ${typeof path}`];
export type Command = Post["request"];
export type Challenge = Extract<Post["response"], { challenge: string }>;

export const audiences = ["public", "office", "personal"] as const satisfies readonly Audience[];
export function within(ceiling: Audience) {
  return audiences.slice(0, audiences.indexOf(ceiling) + 1);
}
const level = oneOf({ public: true, office: true, personal: true } satisfies Record<Audience, true>);
const fields: Fields<Display> = {
  displayId: id,
  name: v => typeof v === "string" && !!v.trim() && v.length <= 96,
  current: level, ceiling: level, audience: level,
  configured: v => v === 0 || v === 1,
  expires: v => v === null || time(v),
  status: oneOf({ active: true, pending: true, inactive: true }),
};
function valid(value: unknown): value is Displays {
  return object(value) && hasFields(value, {
    origin: v => typeof v === "string" && wallOrigin(v),
    displays: arrayOf(row => object(row) && hasFields(row, fields) &&
      [row.current, row.audience].every(v => audiences.findIndex(a => a === v) <= audiences.findIndex(a => a === row.ceiling))),
  });
}

async function request(init: RequestInit): Promise<unknown> {
  if (wallOrigin(window.location.origin)) return null;
  try {
    const result = await window.fetch(path, {
      ...init, mode: "same-origin", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
    });
    return result.status === 200 && compatible(result) ? await result.json() : null;
  } catch {
    return null;
  }
}

export async function readDisplays(signal?: AbortSignal) {
  const data = await request({ method: "GET", signal });
  return valid(data) && new Set(data.displays.map(d => d.displayId)).size === data.displays.length ? data : null;
}

export async function approveDisplay(command: Command, otp: string, requestId: RequestId): Promise<Post["response"] | null> {
  if (!/^\d{6}$/.test(otp)) return null;
  const data = await request({
    method: "POST", body: JSON.stringify(command),
    headers: { "Content-Type": "application/json", "X-Cortex-Step-Up-Otp": otp, "X-Request-Id": requestId },
  });
  if (!object(data)) return null;
  if (command.op === "register" || command.op === "rotate") {
    const { challenge, deadline } = data;
    return validChallenge(challenge) && time(deadline) &&
      deadline > Date.now() && deadline <= Date.now() + 120_000 ? { challenge, deadline } : null;
  }
  return data.ok === true ? { ok: true } : null;
}
