import type { RequestId } from "./request-id";
import { validChallenge } from "./validation";
import type { DeskApiRouteTypes } from "@the-metafactory/cortex/desk-api";
import { wallOrigin } from "./wall";

const path = "/api/desk/wall/v1/pair";
type Pair = DeskApiRouteTypes[`POST ${typeof path}`];
const paired: Pair["status"] = 204;

export async function pairDisplay(challenge: string, requestId: RequestId) {
  if (!wallOrigin(window.location.origin) || !validChallenge(challenge)) return false;
  try {
    const response = await window.fetch(path, {
      method: "POST", mode: "same-origin", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json", "X-Request-Id": requestId },
      body: JSON.stringify({ challenge } satisfies Pair["request"]),
    });
    return response.status === paired;
  } catch {
    return false;
  }
}
