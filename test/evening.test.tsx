import { expect, test } from "bun:test";
import { act } from "react";
import { carryResult, eveningResult, type EveningReview } from "@desk/evening";
import { createMemoryClient } from "@desk/memory-client";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { Evening } from "../src/ui/day/evening";
import { DAY, NOW, view } from "./fixtures/desk";
import { mountDom } from "./fixtures/dom";

const review: EveningReview = {
  day: DAY, version: "a".repeat(64),
  intentions: [
    { taskId: "one", title: "Finish draft", status: "outstanding", carried: false },
    { taskId: "two", title: null, status: "unknown", carried: false },
    { taskId: "routine", title: "Weekly review", status: "skipped", carried: false },
    { taskId: "three", title: "Collect paper", status: "handled", carried: false },
  ],
  carryOver: [{ taskId: "four", title: "Read proof" }],
  weekly: { from: "2026-11-07", through: DAY, daysObserved: 2, helped: 3, missed: 0, unknown: 1, upkeepMinutes: null },
};

test("evening snapshots reject duplicate tasks and contradictory dates", () => {
  const valid = (data: EveningReview) => eveningResult({ ok: true, data }).ok;
  expect(valid(review)).toBe(true);
  expect(valid({ ...review, intentions: null })).toBe(true);
  expect(valid({ ...review, intentions: [...review.intentions!, ...review.intentions!] })).toBe(false);
  expect(valid({ ...review, carryOver: [...review.carryOver, ...review.carryOver] })).toBe(false);
  expect(valid({ ...review, day: "2026-11-14" })).toBe(false);
});

test("the receipt must match the requested task, ID and next local date", () => {
  const input = { taskId: "one", version: review.version, confirmed: true } as const;
  const receipt = { taskId: "one", requestId: crypto.randomUUID(), day: DAY, forDay: "2026-11-14" };
  const valid = (patch: Partial<typeof receipt>) => carryResult({ ok: true, data: { ...receipt, ...patch } }, input, receipt.requestId).ok;
  expect(valid({})).toBe(true);
  expect(valid({ requestId: crypto.randomUUID() })).toBe(false);
  expect(valid({ taskId: "two" })).toBe(false);
  expect(valid({ forDay: DAY })).toBe(false);
});

function eveningPanel() {
  const client = createMemoryClient();
  client.seed("evening", { ok: true, data: review });
  const dom = mountDom();
  const click = async (title: string) => {
    const button = [...dom.container.querySelectorAll("button")].find(node => node.textContent === title);
    if (!button) throw new Error(title);
    await act(async () => { button.click(); });
  };
  const show = async (enabled = true, delta = 0) => {
    const desk = view({ generatedAt: NOW + delta, timeZone: "Europe/Zurich" });
    await act(async () => {
      dom.root.render(<I18nProvider value={createI18n("en")}><Evening client={client} desk={desk} enabled={enabled}>{null}</Evening></I18nProvider>);
    });
  };
  return { dom, click, show, client };
}

test("Day preserves unknown upkeep and retries only the confirmed request", async () => {
  const { dom, click, show, client } = eveningPanel();
  client.seed("carry", { ok: false, status: 0, message: null });
  try {
    await show();
    expect(dom.container.textContent).toContain("Helped · 3. Missed · 0.");
    expect(dom.container.textContent).toContain("Weekly review · Skipped");
    expect(dom.container.textContent).toContain("Upkeep in minutes · Unknown");
    expect(dom.container.textContent?.match(/Read proof/g)).toHaveLength(1);
    expect(dom.container.querySelectorAll("button")).toHaveLength(1);
    await click("Carry forward");
    await click("Cancel");
    expect(client.calls).toHaveLength(1);
    await click("Carry forward");
    await click("Confirm carry-over");
    await click("Retry same request");
    expect(client.calls[1]?.args[0]).toEqual({ taskId: "one", version: review.version, confirmed: true });
    expect(client.calls[2]?.args).toEqual(client.calls[1]?.args);
  } finally {
    await dom.cleanup();
  }
});

test("a 409 survives refresh, while selection and uncertain retries belong to one review version", async () => {
  const { dom, click, show, client } = eveningPanel();
  try {
    await show();
    await click("Carry forward");
    client.seed("carry", { ok: false, status: 409, message: null });
    client.seed("evening", { ok: true, data: { ...review, version: "b".repeat(64) } });
    await click("Confirm carry-over");
    expect(dom.container.querySelector('[role="status"]')?.textContent).toBe("The day changed. Check the latest review.");
    expect(dom.container.textContent).not.toContain("Confirm carry-over");
    await click("Carry forward");
    expect(dom.container.querySelector('[role="status"]')).toBeNull();
    client.seed("carry", { ok: false, status: 0, message: null });
    await click("Confirm carry-over");
    expect(dom.container.textContent).toContain("Retry same request");
    client.seed("evening", { ok: true, data: { ...review, version: "c".repeat(64) } });
    await show(true, 1);
    expect(dom.container.querySelector('[role="status"]')).toBeNull();
    expect(dom.container.textContent).not.toContain("Retry same request");
    await click("Carry forward");
    expect(dom.container.textContent).toContain("Confirm carry-over");
  } finally {
    await dom.cleanup();
  }
});

test("a fresh review is required after Day changes date or recovers from an error", async () => {
  const { dom, client, show } = eveningPanel();
  try {
    await show(true);
    expect(dom.container.textContent).toContain("Read proof");
    await show(true, 86_400_000);
    expect(dom.container.textContent).not.toContain("Read proof");
    await show(true);
    expect(dom.container.textContent).toContain("Read proof");
    await show(false);
    client.evening = () => new Promise(() => {});
    await show(true);
    expect(dom.container.textContent).not.toContain("Read proof");
  } finally {
    await dom.cleanup();
  }
});
