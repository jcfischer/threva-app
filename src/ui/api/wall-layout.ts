import type { WallLayout, WallLayoutDocument, WallLayoutRequest, WallLayoutResponse, WallPreset } from "@the-metafactory/cortex/desk-api";
import type { RequestId } from "./request-id";
import { arrayOf, id } from "./validation";
import { compatible, wallOrigin } from "./wall";
import { gridError, rectangle } from "./wall-grid";
import { shape, unique } from "./wall-strategy";

export type { WallLayout, WallLayoutDocument, WallLayoutResponse, WallPreset };
const key = (value: unknown) => typeof value === "string" && /^[a-f0-9]{32}$/.test(value);
const validName = (value: unknown) => typeof value === "string" && value === value.trim().normalize() &&
  /^[^\p{Cc}\p{Cf}]{1,40}$/u.test(value);
const grid = (value: unknown) => Array.isArray(value) && value.length <= 8 && value.every(rectangle) && !gridError(value);
const presets = { operational: grid, strategic: grid, overview: grid };
export const presetIds = Object.keys(presets) as WallPreset[];
function collection(identifier: typeof key) {
  const layout = shape<WallLayout>({
    id: identifier, name: validName, preset: v => typeof v === "string" && Object.hasOwn(presets, v), panels: grid,
  });
  const check = shape<WallLayoutDocument>({
    version: v => v === 1, revision: key, active: identifier, layouts: arrayOf(layout),
  });
  return (value: unknown): value is WallLayoutDocument =>
    check(value) && value.layouts.length <= 32 && value.layouts.some(l => l.id === value.active) &&
    unique(value.layouts.map(l => l.id)) && unique(value.layouts.map(l => l.name.toUpperCase()));
}

export const validDraft = collection(v => key(v) || (typeof v === "string" && /^new:[\w-]{1,64}$/.test(v)));
const response = shape<WallLayoutResponse>({ document: collection(key), presets: shape<WallLayoutResponse["presets"]>(presets) });
type Command = Extract<WallLayoutRequest, { op: "read" }> |
  (Extract<WallLayoutRequest, { op: "save" }> & { requestId: RequestId });
type Result = { state: "ok"; data: WallLayoutResponse } |
  { state: "denied" | "conflict" | "upgrade" | "invalid" | "retry" };

export async function requestLayouts(command: Command, otp: string, signal: AbortSignal): Promise<Result> {
  if (wallOrigin(window.location.origin) || !/^\d{6}$/.test(otp) || signal.aborted) return { state: "denied" };
  if (!id(command.displayId) || (command.op === "save" && !validDraft(command.document))) return { state: "invalid" };
  try {
    const reply = await window.fetch("/api/desk/wall/v1/layouts", {
      method: "POST", mode: "same-origin", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json", "X-Cortex-Step-Up-Otp": otp },
      body: JSON.stringify(command), signal,
    });
    if (reply.status === 403 || reply.status === 401) return { state: "denied" };
    if (reply.status === 409) return { state: "conflict" };
    if (reply.status === 400) return { state: "invalid" };
    if (reply.status >= 500) return { state: "retry" };
    if (reply.status !== 200 || !compatible(reply)) return { state: "upgrade" };
    const data: unknown = await reply.json();
    return response(data) ? { state: "ok", data } : { state: "upgrade" };
  } catch {
    return { state: "retry" };
  }
}
