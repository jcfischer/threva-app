import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createMemoryClient } from "@desk/memory-client";
import type { OutcomeTrendWorkspace } from "@desk/outcome-trend";
import { App } from "../src/ui/app";
import { OutcomeTrend } from "../src/ui/portfolio/outcome-trend";
import { DAY, NOW, seededApp, view } from "./fixtures/desk";
import { mountDom, type MountedDom } from "./fixtures/dom";

const empty: OutcomeTrendWorkspace = {
  version: "a".repeat(64), day: DAY, dayStartedAt: NOW - 36000000, canRecord: true,
  trend: {
    outcome: "situational-awareness", goal: "G11", maturity: "provisional",
    openings: [], counterevidence: [], helped: null, missed: null, unknown: null, upkeepMinutes: null, proposal: null,
  },
};
const three: OutcomeTrendWorkspace = {
  ...empty,
  trend: {
    ...empty.trend,
    openings: Array.from({ length: 3 }, (_, index) => ({
      id: crypto.randomUUID(), at: NOW + index, score: "helped", upkeepMinutes: index + 1, unsupportedClaim: false,
    })),
    counterevidence: [{ repository: "fixture/desk", number: 12, day: DAY, at: NOW }],
    helped: 3, missed: 0, unknown: 0, upkeepMinutes: 6, proposal: { id: "b".repeat(64), target: "advanced" },
  },
};

let dom: MountedDom;
beforeEach(() => { dom = mountDom(["FormData"]); });
afterEach(async () => { await dom.cleanup(); });

const writes = (client: ReturnType<typeof createMemoryClient>) => client.calls.filter(call => call.name === "trend.write");

function trendApp() {
  const client = createMemoryClient();
  seededApp(client);
  client.seed("contract", { ok: true, data: { version: "2.22.0" } });
  client.seed("trend.read", { ok: true, data: empty });
  client.seed("trend.write", { ok: true, data: empty });
  return client;
}

async function click(label: string) {
  const button = [...dom.container.querySelectorAll("button")].find(el => el.textContent === label);
  expect(button).toBeDefined();
  await act(async () => { button!.click(); });
}

test("an empty server day has unknown observations and upkeep", async () => {
  const client = createMemoryClient();
  client.seed("trend.read", { ok: true, data: empty });
  await act(async () => { dom.root.render(<OutcomeTrend client={client.trend} pendingOpening={Promise.resolve()} />); });
  expect([...dom.container.querySelectorAll("dd")].map(el => el.textContent)).toEqual(["Unknown", "Unknown", "Unknown", "Unknown"]);
  expect(writes(client)).toHaveLength(0);
});

test("shows server benefit, upkeep and issue refs separately and only applies proposals on confirmation", async () => {
  const client = createMemoryClient();
  client.seed("trend.read", { ok: true, data: three });
  const revert = { id: "c".repeat(64), target: "provisional" } as const;
  client.seed("trend.write", (input, requestId) => ({
    ok: true, data: {
      ...three, version: "d".repeat(64), receipt: { requestId, replayed: false },
      trend: { ...three.trend, maturity: "advanced", proposal: input.action.kind === "score" ? revert : null },
    },
  }));
  await act(async () => { dom.root.render(<OutcomeTrend client={client.trend} pendingOpening={Promise.resolve()} />); });
  expect([...dom.container.querySelectorAll("dd")].map(el => el.textContent)).toEqual(["3", "0", "0", "6"]);
  expect(dom.container.querySelector("a")?.href).toBe("https://github.com/fixture/desk/issues/12");
  expect(writes(client)).toHaveLength(0);
  await click("Confirm advancement");
  expect(writes(client)[0]?.args[0]).toMatchObject({ approved: true, action: { kind: "confirm", proposalId: three.trend.proposal?.id } });
  const score = dom.container.querySelector<HTMLSelectElement>("select[name=score]")!;
  score.value = "missed";
  await act(async () => { score.form!.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); });
  expect(writes(client)[1]?.args[0]).toMatchObject({ expectedVersion: "d".repeat(64), action: {
    kind: "score", score: "missed", openingId: three.trend.openings[0]?.id, upkeepMinutes: 1, unsupportedClaim: false,
  } });
  expect(writes(client)).toHaveLength(2);
  expect(dom.container.textContent).toContain("Proposal to return Situational awareness to Provisional.");
  await click("Confirm return to Provisional");
  expect(writes(client)[2]?.args[0]).toMatchObject({ action: { kind: "confirm", proposalId: revert.id } });
});

test("Day entries record once, including after navigation back to Day", async () => {
  const client = trendApp();
  const app = () => act(async () => { dom.root.render(<App client={client} />); });
  await app();
  expect(writes(client)).toHaveLength(1);
  await app();
  await click("Day");
  expect(writes(client)).toHaveLength(1);
  await click("Development");
  expect(writes(client)).toHaveLength(1);
  await click("Day");
  expect(writes(client)).toHaveLength(2);
  expect(new Set(writes(client).map(write => write.args[1])).size).toBe(2);
});

test("a read-only trend shows evidence without recording Day openings or offering edits", async () => {
  const client = trendApp();
  client.seed("trend.read", { ok: true, data: { ...three, canRecord: false } });
  await act(async () => { dom.root.render(<App client={client} />); });
  expect(writes(client)).toHaveLength(0);
  await click("Strategy");
  const panel = dom.container.querySelector(".outcome-trend")!;
  expect([...panel.querySelectorAll("dd")].map(el => el.textContent)).toEqual(["3", "0", "0", "6"]);
  expect(panel.querySelector("button, form")).toBeNull();
  expect(panel.querySelector("a")?.textContent).toBe("fixture/desk#12");
});

test("opening is deferred until Day is loaded and visible, and closing Settings does not count again", async () => {
  const client = trendApp();
  const desk = Promise.withResolvers<{ ok: true; data: ReturnType<typeof view> }>();
  client.seed("desk", () => desk.promise);
  await act(async () => { dom.root.render(<App client={client} />); });
  expect(writes(client)).toHaveLength(0);
  await click("Account");
  await click("Settings");
  await act(async () => { desk.resolve({ ok: true, data: view() }); });
  expect(writes(client)).toHaveLength(0);
  await click("Back");
  expect(writes(client)).toHaveLength(1);
  await click("Account");
  await click("Settings");
  await click("Back");
  expect(writes(client)).toHaveLength(1);
});

test("an uncertain Day opening resends the same payload and request ID", async () => {
  const client = trendApp();
  client.seed("trend.write", () => writes(client).length === 1
    ? { ok: false, status: 503, message: null }
    : { ok: true, data: empty });
  await act(async () => { dom.root.render(<App client={client} />); });
  expect(writes(client)).toHaveLength(2);
  expect(writes(client)[0]?.args).toEqual(writes(client)[1]?.args);
});

test("a Day opening version conflict refreshes the version while retaining the opening identity", async () => {
  const client = createMemoryClient();
  seededApp(client);
  const fresh = "f".repeat(64);
  client.seed("contract", { ok: true, data: { version: "2.22.0" } });
  client.seed("trend.read", () => ({ ok: true, data: writes(client).length ? { ...empty, version: fresh } : empty }));
  client.seed("trend.write", () => writes(client).length === 1
    ? { ok: false, status: 409, message: null }
    : { ok: true, data: empty });
  await act(async () => { dom.root.render(<App client={client} />); });
  expect(writes(client)).toHaveLength(2);
  const [initial, retried] = writes(client).map(call => call.args);
  expect(initial?.[0]).toMatchObject({ expectedVersion: empty.version, action: { kind: "open", openingId: expect.any(String) } });
  expect(retried?.[0]).toEqual({ ...(initial?.[0] as object), expectedVersion: fresh });
  expect(retried?.[1]).not.toBe(initial?.[1]);
});

test("a background Day tab records once on the same day and records a new visit after the Cortex day changes", async () => {
  const client = trendApp();
  let snapshot = empty;
  client.seed("trend.read", () => ({ ok: true, data: snapshot }));
  let hidden = true;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  await act(async () => { dom.root.render(<App client={client} />); });
  expect(writes(client)).toHaveLength(0);
  for (const background of [false, true, false]) {
    await act(async () => {
      hidden = background;
      document.dispatchEvent(new window.Event("visibilitychange"));
    });
    expect(writes(client)).toHaveLength(1);
  }
  await click("Account");
  await click("Settings");
  snapshot = { ...empty, version: "f".repeat(64), day: "2026-11-14" };
  for (const background of [true, false]) {
    await act(async () => {
      hidden = background;
      document.dispatchEvent(new window.Event("visibilitychange"));
    });
  }
  expect(writes(client)).toHaveLength(1);
  await click("Back");
  expect(writes(client)).toHaveLength(2);
  expect(writes(client)[1]?.args[0]).toMatchObject({ expectedVersion: snapshot.version });
});

test.each([true, false])("a transient Day read retries once and only warns about an unconfirmed opening (the retry succeeds: %s)", async recovered => {
  const client = trendApp();
  let reads = 0;
  client.seed("trend.read", () => {
    reads += 1;
    return reads === 1 || (reads === 2 && !recovered)
      ? { ok: false, status: 503, message: null }
      : { ok: true, data: empty };
  });
  await act(async () => { dom.root.render(<App client={client} />); });
  expect(reads).toBe(2);
  expect(writes(client)).toHaveLength(recovered ? 1 : 0);
  await click("Strategy");
  const notice = dom.container.textContent?.includes("An opening in this tab could not be confirmed.");
  expect(notice).toBe(!recovered);
});

test("an unreadable Cortex day after tab return warns about missing evidence", async () => {
  const client = trendApp();
  let offline = false;
  let hidden = false;
  client.seed("trend.read", () => offline ? { ok: false, status: 503, message: null } : { ok: true, data: empty });
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  await act(async () => { dom.root.render(<App client={client} />); });
  expect(writes(client)).toHaveLength(1);
  offline = true;
  for (const background of [true, false]) {
    await act(async () => {
      hidden = background;
      document.dispatchEvent(new window.Event("visibilitychange"));
    });
  }
  offline = false;
  expect(writes(client)).toHaveLength(1);
  await click("Strategy");
  expect(dom.container.textContent).toContain("An opening in this tab could not be confirmed.");
});
