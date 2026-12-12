import { expect, test } from "bun:test";
import { act } from "react";
import type { Window as HappyWindow } from "happy-dom";
import { createMemoryClient } from "@desk/memory-client";
import { App } from "../src/ui/app";
import { en } from "../src/ui/i18n/en";
import { item, seededApp, view } from "./fixtures/desk";
import { mountDom } from "./fixtures/dom";

const DECISION = item({ key: "decision", kind: "decision", title: "Confirm the venue", detail: { summary: "Private decision body", links: [] } });
test("an attention link opens the exact card even behind another item, and a missing key never opens a substitute", async () => {
  const dom = mountDom();
  const browser = window as unknown as HappyWindow;
  const client = createMemoryClient();
  const other = item({ ...DECISION, key: "item #2 & +", title: "Second decision" });
  seededApp(client, { desk: view({ items: [DECISION, other] }) });
  try {
    browser.happyDOM.setURL("http://localhost/?view=attention#key=i%3Adecision");
    await act(async () => dom.root.render(<App client={client} />));
    expect(dom.container.querySelector(".cards .q")?.textContent).toBe(DECISION.title);
    for (const key of [other.key, "removed"]) {
      browser.happyDOM.setURL("http://localhost/?view=attention#" + new URLSearchParams({ key: "i:" + key }).toString());
      await act(async () => window.dispatchEvent(new window.Event("hashchange")));
      expect(dom.container.querySelector(".cards .q")?.textContent).toBe(key === other.key ? other.title : undefined);
      if (key === "removed") expect(dom.container.textContent).toContain(en["wall.attention.gone"]);
    }
    expect(client.calls.every(call => ["contract", "desk", "myDay", "studio"].includes(call.name))).toBe(true);
  } finally {
    await dom.cleanup();
  }
});
