import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { LiveWorkSnapshot, PlacementSnapshot } from "@desk/types";
import { createI18n, I18nProvider, type Locale } from "../src/ui/i18n";
import { LiveOverview } from "../src/ui/wall/live-overview";
import { LivePreferences } from "../src/ui/wall/live-preferences";
import { mountDom, type MountedDom } from "./fixtures/dom";
import { placementLive, placementScenario, placementSnapshot } from "./fixtures/wall-placement";

let dom: MountedDom;
beforeEach(() => { dom = mountDom(); });
afterEach(async () => dom.cleanup());

const rows = (selector: string) => [...dom.container.querySelectorAll(selector)].map(el => el.textContent);
const render = async (placement: PlacementSnapshot | null, live: LiveWorkSnapshot | null, exploring = false, locale: Locale = "en") => {
  await act(async () => dom.root.render(<I18nProvider value={createI18n(locale)}>
    <LivePreferences>
      <LiveOverview snapshot={live} placement={placement} exploring={exploring} navigate={() => {}} />
    </LivePreferences>
  </I18nProvider>));
};

test("overview joins released aliases to their own attempt and session without displaying identity keys", async () => {
  await render({ ...placementSnapshot, observations: placementSnapshot.observations.toReversed() }, placementLive);
  expect(rows(".live-spotlight .live-placement")[0]).toContain("Atlas");
  expect(rows(".live-others .live-placement")[0]).toContain("Birch");
  expect(dom.container.innerHTML).not.toMatch(/Cedar|budget|Receipt/);
  for (const item of placementSnapshot.observations) expect(dom.container.innerHTML).not.toContain(item.requestId);
  await render(placementSnapshot, { ...placementLive, runs: placementLive.runs.map(run => ({ ...run, sessionId: "replacement" })) });
  expect(rows(".live-placement")).toHaveLength(0);
  await render(null, placementLive);
  expect(dom.container.textContent).toContain("Placement unavailable");
  expect(dom.container.textContent).toContain("Review layout");
});

test("Explore explains choices, capacity, reservation and project cost only at the permitted detail level", async () => {
  await render(placementSnapshot, placementLive, true);
  const details = rows(".live-placement-details")[0];
  for (const fact of ["Atlas", "Automatic", "Cedar", "busy", "Capacity", "Slot reserved", "Project budget", "12", "30"]) {
    expect(details).toContain(fact);
  }
  const select = dom.container.querySelector<HTMLSelectElement>("header select")!;
  await act(async () => {
    select.value = "minimal";
    select.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  expect(dom.container.innerHTML).not.toMatch(/Atlas|Birch|Cedar|budget|Capacity|reserved/);
  expect(rows(".live-placement")).toHaveLength(2);
});

test("an all-refused request can be explored without a fabricated run, pin or progress", async () => {
  const { live, placement } = placementScenario("refused");
  await render(placement, live);
  expect(rows(".live-standalone .live-placement")[0]).toContain("No machine selected");
  expect(dom.container.querySelector(".live-lanes button, [role=progressbar]")).toBeNull();
  await render(placement, null, true, "de");
  expect(rows(".live-standalone .live-placement-details")[0]).toContain("Kein Rechner ausgewählt");
  expect(dom.container.querySelector(".live-inspect, .live-standalone button")).toBeNull();
});

for (const [name, message] of [
  ["disconnected", "Disconnected · outcome unknown"],
  ["awaiting-verification", "Awaiting verification"],
  ["cancelled", "Cancelled"],
  ["verified", "Verified"],
] as const) {
  test(`Explore presents ${name} once with independently released evidence`, async () => {
    const { live, placement } = placementScenario(name);
    await render(placement, live, true);
    const states = rows(`[data-placement="${name}"]`);
    expect(states).toHaveLength(1);
    expect(states[0]).toContain(message);
    const details = rows(".live-placement-details").join(" ");
    if (name === "cancelled") expect(details).toContain("Cleanup");
    if (name === "awaiting-verification") expect(details).toContain("Receipt validated");
    if (name !== "verified") expect(details).not.toContain("Verified");
  });
}

for (const locale of ["en", "de"] as const) {
  test(`Explore dates a fresh project budget and withdraws amounts and capacity on expiry (${locale})`, async () => {
    await render(placementSnapshot, placementLive, true, locale);
    const nextReset = new Date(placementSnapshot.observations[0].budget!.resetsAt);
    const { date, time, t } = createI18n(locale);
    expect(rows(".live-budget")[0]).toContain(date(nextReset));
    expect(rows(".live-budget")[0]).toContain(time(nextReset));
    const { live, placement } = placementScenario("disconnected");
    await render(placement, live, true, locale);
    expect(rows(".live-budget")).toEqual([t("wall.placement.expiredBudget")]);
    expect(rows(".live-capacity")).toHaveLength(0);
  });
}

test("a retry keeps its assignment distinct and cannot inherit evidence from a reassigned session", async () => {
  const { live, placement } = placementScenario("verified");
  const retry = placementLive.runs[1];
  live.runs.push(retry);
  live.spotlightRunId = retry.id;
  placement.observations.push(placementSnapshot.observations[1]);
  await render(placement, live);
  expect(rows(".live-spotlight .live-placement")).toEqual(["Assigned · Birch"]);
  expect(rows(".live-others .live-placement")).toEqual(["Verified · Atlas · Cleanup confirmed"]);
  live.runs[0] = { ...live.runs[0], id: "reassigned" };
  await render(placement, live);
  expect(rows("[data-placement=verified]")).toHaveLength(0);
});

test("both assignments precede requests without live sessions", async () => {
  const extra = placementScenario("refused").placement.observations;
  const mixed = { ...placementSnapshot, observations: [...extra, ...placementSnapshot.observations] };
  await render(mixed, placementLive);
  expect(rows(".live-placement")).toEqual(["Assigned · Atlas", "Assigned · Birch", "No machine selected"]);
});
