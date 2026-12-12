import assert from "node:assert/strict";
import type { BrowserContext, WebSocketRoute } from "playwright-core";
import type { WallSnapshot } from "@desk/wall";
import { MAX_WALL_LEASE_MS } from "@desk/wall-snapshot";

export const displayOrigin = "http://wall-12345.localhost:12345";
export const wallPath = "/api/desk/wall/v1/";
export const apiVersion = "2.6.0";
export const deskHeaders = { "X-Desk-Api-Version": apiVersion };

const assets = new Map([["/", "wall.html"], ["/wall.js", "wall.js"], ["/wall.css", "wall.css"]]);

export type Capability = "ready" | "revoked" | "unsupported";

interface Options {
  snapshot: () => WallSnapshot;
  capability?: () => Capability;
  privateLog?: (text: string) => boolean;
}

export async function installWall(context: BrowserContext, options: Options) {
  let socket: WebSocketRoute | undefined;
  let reads = 0;
  let violations = 0;
  context.on("weberror", () => { violations++; });
  context.on("console", message => { if (options.privateLog?.(message.text())) violations++; });
  context.on("dialog", dialog => { violations++; void dialog.dismiss(); });
  await context.routeWebSocket("**/*", ws => {
    if (ws.url() !== displayOrigin.replace("http:", "ws:") + wallPath + "changes") violations++;
    socket = ws;
    ws.onMessage(() => { violations++; });
  });
  await context.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "GET" && url.origin === displayOrigin && !url.search) {
      const asset = assets.get(url.pathname);
      if (asset) return route.fulfill({ path: "dist/ui/" + asset });
      const state = options.capability?.() ?? "ready";
      if (url.pathname === wallPath + "capabilities") {
        if (state === "revoked") return route.fulfill({ status: 401 });
        return route.fulfill({ headers: deskHeaders, json: { version: state === "unsupported" ? 2 : 1 } });
      }
      if (state === "ready" && url.pathname === wallPath + "snapshot") {
        reads++;
        const observedAt = await request.frame().page().evaluate(() => Date.now());
        return route.fulfill({ headers: deskHeaders, json: { ...options.snapshot(), observedAt, expiresAt: observedAt + MAX_WALL_LEASE_MS } });
      }
    }
    violations++;
    return route.abort();
  });
  return {
    reads: () => reads,
    change() {
      assert(socket);
      socket.send("changed");
    },
    async revoke() {
      assert(socket);
      await socket.close({ code: 1008 });
    },
    check: () => { assert.equal(violations, 0, "Unexpected request, alert, error or log"); },
  };
}
