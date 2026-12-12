import type { DeskApiRouteTypes } from "@the-metafactory/cortex/desk-api";
import { wallOrigin } from "./wall";

const path = "/api/desk/wall/v1/pair";
type Pair = DeskApiRouteTypes[`POST ${typeof path}`];
const paired: Pair["status"] = 204;

export async function pairDisplay(challenge: string) {
  if (!wallOrigin(window.location.origin) || !/^[\w-]{22}$/.test(challenge)) return false;
  try {
    const response = await window.fetch(path, {
      method: "POST", mode: "same-origin", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ challenge } satisfies Pair["request"]),
    });
    return response.status === paired;
  } catch {
    return false;
  }
}
