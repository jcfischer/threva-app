import { expect, test } from "bun:test";
import type { Window as HappyWindow } from "happy-dom";
import { act } from "react";
import { createMemoryClient, type ReplyOf } from "@desk/memory-client";
import { App } from "../src/ui/app";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { item, seededApp, view } from "./fixtures/desk";
import { mountDom } from "./fixtures/dom";
import { fakeClock } from "./fixtures/wall-clock";
import { criteriaSnapshot, readyEmptySnapshot } from "./fixtures/wall-live-work";

test("a pinned run loses its evidence on access denial and a late response cannot restore it after Reveal", async () => {
  const dom = mountDom();
  const url = "http://localhost:8790/?view=wall";
  (window as unknown as HappyWindow).happyDOM.setURL(url);
  const clock = fakeClock(Date.now());
  const client = createMemoryClient();
  const find = (selector: string) => dom.container.querySelector<HTMLElement>(selector)!;
  const click = (selector: string) => act(async () => find(selector).click());
  const poll = () => act(async () => clock.advance(15_000));
  const live = { ok: true, data: criteriaSnapshot } as const;
  try {
    seededApp(client, { desk: view({ items: [item({ key: "sample", kind: "decision", title: "Review card" })] }) });
    client.seed("liveWork", live);
    await act(async () => dom.root.render(<I18nProvider value={createI18n("en")}><App client={client} /></I18nProvider>));
    await click('[aria-label="Pin Review layout"]');
    await click('[aria-label="Criteria for Review layout"].live-criteria-toggle');
    expect(find(".live-criteria").textContent).toContain("Browser test passed");
    expect(find(".live-spotlight .live-counts").textContent).toContain("1 of 4 passed");
    expect(find(".live-breakdown .live-counts").textContent).toContain("1 of 1 passed");

    client.seed("liveWork", { ok: false, status: 403, message: null });
    await poll();
    expect(find(".live-spotlight").textContent).toContain("Pinned session unavailable");
    expect(dom.container.innerHTML).not.toMatch(/Review layout|Check sizing|Browser test passed/);
    expect(find(".wall-attention a").textContent).toBe("Review card");

    const late = Promise.withResolvers<ReplyOf<"liveWork">>();
    let pending: AbortSignal | undefined;
    client.seed("liveWork", signal => {
      pending = signal;
      return late.promise;
    });
    await poll();
    expect(pending).toBeDefined();
    expect(pending?.aborted).toBe(false);
    await act(async () => window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "p" })));
    expect(pending?.aborted).toBe(true);
    client.seed("liveWork", { ok: true, data: readyEmptySnapshot });
    await click(".wall-curtain button");
    await act(async () => late.resolve(live));
    expect(dom.container.querySelectorAll('.live-coverage [data-state="idle"]')).toHaveLength(5);
    expect(find(".live-spotlight").textContent).toContain("Pinned session unavailable");
    expect(window.localStorage.length).toBe(1);
    expect(window.localStorage.getItem("threva.wall.pin")).toBe("alpha");
    expect(window.location.href).toBe(url);

    client.seed("liveWork", live);
    await poll();
    expect(find(".live-spotlight").textContent).toContain("Review layout");
    expect(find(".live-criteria")).toBeNull();
    expect(dom.container.querySelectorAll(".wall-attention > li")).toHaveLength(1);
    expect(find(".wall-attention a").textContent).toBe("Review card");
    expect(dom.container.querySelectorAll(".wall-panel")).toHaveLength(3);
  } finally {
    clock.restore();
    await dom.cleanup();
  }
});
