import { expect, test } from "bun:test";
import { act } from "react";
import { Wall } from "../src/ui/wall/view";
import { retirePin } from "../src/ui/wall/live-preferences";
import { I18nProvider, createI18n, type Locale } from "../src/ui/i18n";
import { validWall } from "@desk/wall-snapshot";
import type { WallState } from "@desk/wall";
import { mountDom } from "./fixtures/dom";
import { feed, operational } from "./fixtures/wall-snapshot";
import { placementScenario } from "./fixtures/wall-placement";

function sample() {
  const snapshot = operational();
  const data = snapshot.operational;
  const task = { id: "private-id", title: "Plan review", context: ["Studio"], dueDate: "2027-01-12" };
  data.now = { ...task, selection: "unverified" };
  data.comingUp = ["Kickoff", "Planning", "Follow up"].map((title, i) => ({
    id: `meeting-${i}`, kind: "meeting", title, start: snapshot.observedAt + 3600000 * i, end: snapshot.observedAt + 3600000 * (i + 1),
  }));
  data.comingUp.push({ ...task, kind: "todo" });
  data.needsYou = ["Layout", "Layout", "Agenda", "Plan"].map((title, i) => ({ id: `card-${i}`, kind: "decision", title }));
  return snapshot;
}

async function mount(locale: Locale = "en") {
  const dom = mountDom();
  const client = feed();
  const snapshot = sample();
  client.seed({ state: "ready", snapshot });
  await act(async () => dom.root.render(<I18nProvider value={createI18n(locale)}><Wall watch={client.watch} /></I18nProvider>));
  const find = (selector: string) => dom.container.querySelector<HTMLElement>(selector)!;
  const click = async (selector: string) => { await act(async () => find(selector).click()); };
  const emit = async (state: WallState) => {
    client.seed(state);
    await act(async () => client.refresh());
  };
  return { ...dom, client, snapshot, find, click, emit };
}

test("snapshot order and exact identity survive duplicate titles, unmatched live waits and inline detail", async () => {
  const { container, find, click, snapshot, cleanup } = await mount();
  try {
    expect(validWall(snapshot, {}, Date.now())).toBe(true);
    expect([...container.querySelectorAll("h2")].map(h => h.textContent)).toEqual(["Needs you", "Now", "Coming up", "Live work"]);
    expect(find(".wall-attention").textContent).toBe("LayoutLayoutAgenda");
    expect(container.textContent).toContain("Calendar availability is unknown.");
    for (const panel of ["needs-you", "coming-up"]) {
      const scope = `[data-panel="${panel}"]`;
      expect(find(scope).querySelectorAll("li")).toHaveLength(3);
      await click(scope + " button");
      expect(find(scope).querySelectorAll("li")).toHaveLength(4);
    }
    for (const selector of [".wall-attention", ".wall-next-list", ".wall-next-row:last-child", '[data-panel="now"]']) {
      await click(selector + " summary");
      expect(find(selector + " details[open] p").textContent).toBeTruthy();
    }
    expect(find(".wall-attention").textContent).toContain("Decision");
    expect(find(".wall-next-list").textContent).toContain("Due 2027-01-12");
    expect(container.innerHTML).not.toMatch(/private-id|card-0|meeting-0|href=/);
  } finally {
    await cleanup();
  }
});

test("collapsed previews skip hidden rows on refresh until their panel expands", async () => {
  const { snapshot, emit, click, cleanup } = await mount();
  const accessed = new Set<string>();
  const { comingUp, needsYou } = snapshot.operational;
  try {
    for (const row of [comingUp[3], needsYou[3]]) {
      const title = row.title;
      Object.defineProperty(row, "title", { get() { accessed.add(title); return title; } });
    }
    await emit({ state: "ready", snapshot });
    expect(accessed.size).toBe(0);
    await click('[data-panel="needs-you"] button');
    expect([...accessed]).toEqual(["Plan"]);
    await click('[data-panel="coming-up"] button');
    expect([...accessed]).toEqual(["Plan", "Plan review"]);
  } finally {
    await cleanup();
  }
});

for (const locale of ["en", "de"] as const) {
  test(`missing source remains distinct from empty and recovers in ${locale}`, async () => {
    const { snapshot, emit, find, cleanup } = await mount(locale);
    const { t } = createI18n(locale);
    const data = snapshot.operational;
    try {
      data.needsYou = [];
      data.coverage.studio = "unavailable";
      data.coverage.calendar = "partial";
      await emit({ state: "ready", snapshot });
      expect(find('[data-panel="needs-you"]').textContent).toContain(t("wall.source.unavailable", { source: t("wall.source.studio") }));
      expect(find('[data-panel="needs-you"]').textContent).not.toContain(t("wall.attention.empty"));
      expect(find('[data-panel="coming-up"]').textContent).toContain(t("wall.source.partial", { source: t("wall.source.calendar") }));
      expect(find(".wall-next-list").textContent).toContain("Kickoff");
      data.coverage.studio = "ready";
      await emit({ state: "ready", snapshot });
      expect(find('[data-panel="needs-you"]').textContent).toContain(t("wall.attention.empty"));
    } finally {
      await cleanup();
    }
  });
}

test("P, downgrade, expiry and loss drop selections and clear every panel until revalidated", async () => {
  const { snapshot, emit, find, client, click, cleanup } = await mount();
  try {
    window.localStorage.setItem("threva.wall.pin", "old-id");
    retirePin();
    await click(".live-spotlight button");
    await click(".wall-attention summary");
    await click(".live-criteria-toggle");
    expect(find(".live-criteria")).toBeTruthy();
    expect(window.localStorage.length).toBe(0);
    await act(async () => window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "p" })));
    expect(client.active).toBe(false);
    expect(find("section, details")).toBeNull();
    client.seed({ state: "checking" });
    await click(".wall-curtain button");
    expect(client.active).toBe(true);
    expect(find("section")).toBeNull();
    await emit({ state: "ready", snapshot });
    expect(find("details[open], .live-criteria")).toBeNull();
    expect(find(".live-spotlight").textContent).not.toContain("Pinned");
    const limited = operational(null);
    limited.audience = "office";
    limited.panels = [];
    limited.operational.coverage = { desk: "withheld", studio: "withheld", myDay: "withheld", calendar: "withheld", placement: "withheld", live: "withheld" };
    await emit({ state: "ready", snapshot: limited });
    expect(find("section")).toBeNull();
    expect(find(".wall-neutral")).toBeTruthy();
    for (const state of ["denied", "unavailable", "upgrade"] as const) {
      await emit({ state: "ready", snapshot });
      await click(".wall-live header button");
      await click(".live-inspect");
      await emit({ state });
      expect(find("section, .live-explorer")).toBeNull();
      expect(!!find(".wall-pair")).toBe(state !== "upgrade");
    }
  } finally {
    await cleanup();
  }
});

test("Ranger placement follows the authorized Live work slot without adding an alert", async () => {
  const { emit, find, click, cleanup } = await mount();
  try {
    const { live, placement } = placementScenario("assigned", Date.now());
    const snapshot = operational(live);
    snapshot.operational.placement = placement;
    snapshot.operational.coverage.placement = "ready";
    await emit({ state: "ready", snapshot });
    expect(find(".live-spotlight").textContent).toContain("Atlas");
    expect(find(".wall-attention")).toBeNull();
    await click(".wall-live header button");
    expect(find(".live-explorer").textContent).toContain("Cedar");
    snapshot.panels = snapshot.panels.filter(p => p.id !== "live-work");
    await emit({ state: "ready", snapshot });
    expect(find(".wall-live")).toBeNull();
    expect(find(".wall-grid").textContent).not.toContain("Atlas");
  } finally {
    await cleanup();
  }
});

test("strategy-only layouts show their authorized panels even when their sources are unavailable", async () => {
  const { snapshot, emit, find, cleanup } = await mount();
  try {
    snapshot.panels = [
      { id: "goals", x: 0, y: 0, w: 6, h: 6 },
      { id: "missions", x: 6, y: 0, w: 6, h: 6 },
    ];
    await emit({ state: "ready", snapshot });
    expect(find(".wall-neutral")).toBeNull();
    expect(find('[data-panel="goals"] h2').textContent).toBe(createI18n("en").t("wall.strategy.goals"));
    expect(find('[data-panel="missions"] h2').textContent).toBe(createI18n("en").t("wall.strategy.missions"));
    expect(find(".wall-grid").textContent).not.toContain("Plan review");
  } finally {
    await cleanup();
  }
});
