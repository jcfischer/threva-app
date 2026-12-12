import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import { wallOrigin } from "../src/ui/api/wall";
import { wallPath } from "./wall-browser-fixture";
import { wallAcceptance } from "./verify-wall-acceptance";
import type { Shot } from "./verify-ui-lib";

export function legacyDirectory(status: number, contentType?: string) {
  return status === 404 || (status >= 200 && status < 300 && contentType?.split(";")[0].trim().toLowerCase() === "text/html");
}

export async function wallLive(page: Page, shot: Shot, url?: string) {
  assert(url);
  const directory = await page.request.get(new URL(wallPath + "displays", url).href, { maxRedirects: 0 });
  if (process.env.THREVA_WALL_LIVE === "legacy") {
    assert(legacyDirectory(directory.status(), directory.headers()["content-type"]), "Expected a missing display directory or successful HTML fallback");
  } else {
    assert.equal(directory.status(), 200);
    const data: unknown = await directory.json();
    assert(data && typeof data === "object" && "origin" in data && typeof data.origin === "string" && wallOrigin(data.origin));
    const browser = page.context().browser();
    assert(browser);
    const display = await browser.newPage();
    try {
      await display.goto(data.origin);
      await display.locator('#status[data-state="ready"]').waitFor({ timeout: 10000 });
      assert.equal(await display.locator(".wall-live").count(), 0);
      assert.equal(await display.locator("section.wall-panel:not(.strategy-panel)").count(), 0);
    } finally {
      await display.close();
    }
  }
  await wallAcceptance(page, shot);
}
