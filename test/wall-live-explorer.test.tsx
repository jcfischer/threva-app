import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { Window as HappyWindow } from "happy-dom";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import type { LiveWorkSnapshot } from "@desk/types";
import { LivePreferences } from "../src/ui/wall/live-preferences";
import { LiveExplorer } from "../src/ui/wall/live-explorer";
import { App } from "../src/ui/app";
import { createI18n, I18nProvider, type Locale } from "../src/ui/i18n";
import { seededApp } from "./fixtures/desk";
import { mountDom, type MountedDom } from "./fixtures/dom";
import { fakeClock } from "./fixtures/wall-clock";
import { decisionSnapshot, uncoveredSnapshot } from "./fixtures/wall-live-work";

const url = "http://localhost:8790/?view=wall";
const target = "/mc/?desk=conversation&conversation=00000000-1111-2222-3333-444444444444";
const [parent, child, wait] = decisionSnapshot.runs;
const fixture: LiveWorkSnapshot = {
  ...decisionSnapshot,
  runs: [
    { ...parent, worker: "Ari", openSession: target, toolLabels: ["Proofreader"], fileBasenames: ["List.ts"],
      branch: "feature-new", pullRequest: 423, milestones: ["Draft ready"] },
    { ...child, activity: "First child activity" },
    { ...child, id: "beta2", sessionId: "s4", title: "Second child", activity: "Second child activity" },
    { ...wait, sessionId: parent.sessionId, activity: "Private wait" },
    { ...parent, id: "alpha2", projectId: "p2", sessionId: "s5", project: "Garden", title: "Review layout" },
    { ...parent, id: "solo", projectId: undefined, sessionId: "s6", title: "Separate" },
  ],
};

let dom: MountedDom;
let client: MemoryClient;
let clock: ReturnType<typeof fakeClock>;
const find = (selector: string) => dom.container.querySelector<HTMLElement>(selector)!;
const all = (selector: string) => [...dom.container.querySelectorAll<HTMLElement>(selector)];
const click = async (selector: string) => { await act(async () => find(selector).click()); };
const navigate = () => click(".wall-live header button");
const choose = async (selector: string, value: string) => {
  const select = find(selector) as HTMLSelectElement;
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
};
const detail = (value: string) => choose(".wall-live header select", value);
const grouping = (value: string) => choose(".live-filters select", value);
const filter = (value: string) => choose(".live-filters label:last-child select", value);
const render = async (locale: Locale = "en") => {
  await act(async () => dom.root.render(<I18nProvider value={createI18n(locale)}><App client={client} /></I18nProvider>));
};
const seed = (data: LiveWorkSnapshot) => { client.seed("liveWork", { ok: true, data }); };

beforeEach(() => {
  dom = mountDom();
  (window as unknown as HappyWindow).happyDOM.setURL(url);
  clock = fakeClock(Date.now());
  client = createMemoryClient();
  seededApp(client);
  seed(fixture);
});

afterEach(async () => {
  clock.restore();
  await dom.cleanup();
});

test("project and session groups follow IDs, retaining both cross-session children and an independent root", async () => {
  await render();
  await navigate();
  expect(find(".wall-panels")).toBeNull();
  expect(all(".live-group > summary").map(node => node.textContent)).toEqual(["Demo", "Garden", "No project"]);
  expect(all(".live-session .live-inspect")).toHaveLength(2);
  expect(find(".live-explorer").textContent).toContain("Separate");
  await filter("p1");
  expect(find(".live-explorer").querySelectorAll(".live-group")).toHaveLength(1);
  await click(".live-inspect");
  expect(all(".live-tree .live-tree .live-inspect")).toHaveLength(2);
  await click(".live-tree .live-tree .live-inspect");
  expect(find(".live-group").textContent).toContain("First child activity");
  expect(find(".live-group").textContent).not.toContain("Second child activity");
  await click(".live-tree .live-tree li:last-child .live-inspect");
  expect(find(".live-group").textContent).toContain("Second child activity");
  await grouping("session");
  expect(all(".live-group")).toHaveLength(1);
  await filter("");
  expect(all(".live-group")).toHaveLength(3);
  await click(".live-inspect");
  expect(all(".live-tree .live-tree .live-inspect")).toHaveLength(2);
  await navigate();
  expect(all(".wall-panel")).toHaveLength(3);
  expect(window.location.href).toBe(url);
});

test("privacy levels apply to waits, aria labels, expanded runs and validated links", async () => {
  await render();
  await detail("minimal");
  const richFields = ["Proofreader", "List.ts", "feature-new", "#423", "Draft ready"];
  const expectNoRichFields = () => {
    for (const field of richFields) expect(dom.container.innerHTML).not.toContain(field);
  };
  const privateFields = /Review layout|Private wait|Choose a layout|Verify|conversation=|child activity/;
  expect(dom.container.innerHTML).not.toMatch(privateFields);
  expectNoRichFields();
  expect(find(".wall-attention").textContent).toContain("Demo");
  await navigate();
  await click(".live-inspect");
  expect(dom.container.innerHTML).not.toMatch(privateFields);
  expectNoRichFields();
  expect(find(".live-tree").textContent).toContain("Ari");
  await detail("operational");
  expect(find(".live-tree").textContent).toContain("Verify");
  expectNoRichFields();
  const link = find(".live-tree a") as HTMLAnchorElement;
  expect(link.href).toBe(window.location.origin + target);
  expect(link.target).toBe("_blank");
  expect(link.relList.contains("noopener")).toBe(true);
  await detail("rich");
  for (const label of richFields) {
    expect(find(".live-tree").textContent).toContain(label);
  }
  await detail("minimal");
  expect(dom.container.innerHTML).not.toMatch(privateFields);
  expectNoRichFields();
  await navigate();
  expect(dom.container.innerHTML).not.toMatch(privateFields);
  expectNoRichFields();
});

test("unsupported session destinations leave inline inspection usable", async () => {
  const snapshot = { ...fixture, runs: [{ ...parent, openSession: "https://example.org" + target }] };
  await act(async () => dom.root.render(<LivePreferences><LiveExplorer snapshot={snapshot} pinButton={() => null} /></LivePreferences>));
  await click(".live-inspect");
  expect(find(".live-details").textContent).toContain("Verify");
  expect(find(".live-explorer a")).toBeNull();
});

test("only detail, grouping and opaque pin persist across loss, P, reveal and return", async () => {
  await render("de");
  await navigate();
  await grouping("session");
  await detail("rich");
  await filter("p1");
  await click(".live-inspect");
  await click(".live-tree .live-tree .btn");
  expect(find(".live-pin").textContent).toContain("Check sizing");
  seed(uncoveredSnapshot);
  await act(async () => clock.advance(15_000));
  expect(find(".live-pin").textContent).toContain(createI18n("de").t("wall.live.missing"));
  expect(dom.container.innerHTML).not.toMatch(/Review layout|Check sizing|First child activity/);
  seed(fixture);
  await act(async () => clock.advance(15_000));
  await click(".live-inspect");
  await act(async () => window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "p" })));
  expect(find(".wall-live")).toBeNull();
  expect(dom.container.innerHTML).not.toMatch(/Review layout|Check sizing|conversation=/);
  expect(window.localStorage.length).toBe(3);
  expect(window.localStorage.getItem("threva.wall.pin")).toBe("beta");
  expect(window.localStorage.getItem("threva.wall.detail")).toBe("rich");
  expect(window.localStorage.getItem("threva.wall.group")).toBe("session");
  await click(".wall-curtain button");
  await navigate();
  expect(all(".live-group")).toHaveLength(3);
  expect(all(".live-inspect[aria-expanded=true]")).toHaveLength(0);
  await click(".live-pin button");
  expect(window.localStorage.getItem("threva.wall.pin")).toBeNull();
  expect(window.location.href).toBe(url);
});

test("filtering uses every run's project ID and promotes children whose parent is filtered out", async () => {
  seed({ ...fixture, runs: [parent, { ...child, projectId: "p2", project: "Demo" }] });
  await render();
  await navigate();
  expect(all(".live-filters label:last-child option").map(option => option.textContent)).toEqual(["All projects", "Demo (1)", "Demo (2)"]);
  await click(".live-inspect");
  expect(find(".live-tree .live-tree").textContent).toContain("Check sizing");
  await filter("p1");
  expect(find(".live-tree").textContent).not.toContain("Check sizing");
  expect(find(".live-group > summary").textContent).toBe("Demo (1)");
  await filter("p2");
  expect(find(".live-group > summary").textContent).toBe("Demo (2)");
  expect(find(".live-tree").textContent).toContain("Check sizing");
  expect(find(".live-tree").textContent).not.toContain("Review layout");
  expect(find(".live-tree .live-tree")).toBeNull();
});

test("blocked storage cannot restore Rich or discard the selected pin or grouping on reveal", async () => {
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => key === "threva.wall.detail" ? "rich" : null,
      setItem() { throw new Error("Storage denied"); },
    },
  });
  await render();
  expect(dom.container.innerHTML).toContain("Proofreader");
  await detail("minimal");
  await navigate();
  await grouping("session");
  await click(".live-tree .btn");
  await act(async () => window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "p" })));
  await click(".wall-curtain button");
  expect(dom.container.innerHTML).not.toMatch(/Review layout|Proofreader|Choose a layout|Private wait/);
  expect(find(".wall-live").textContent).toContain(createI18n("en").t("wall.privacy.storage"));
  await navigate();
  expect(find(".live-pin").textContent).toContain("Demo");
  expect(find(".live-group > summary").textContent).toContain("Session");
});

for (const locale of ["en", "de"] as const) {
  test(`project headings and options distinguish fallback names and literal numbered labels (${locale})`, async () => {
    const { t } = createI18n(locale);
    const names = [undefined, t("wall.live.unnamed", { number: 1 }), t("wall.live.ungrouped"), undefined,
      t("wall.live.all"), "Demo", "Demo", "Demo (1)"];
    seed({ ...fixture, spotlightRunId: null, runs: names.map((project, index) => ({
      ...parent, id: `r${index}`, projectId: index === 3 ? undefined : `p${index}`, project,
    })) });
    await render(locale);
    await navigate();
    const options = all(".live-filters label:last-child option").map(option => option.textContent);
    expect(new Set(options).size).toBe(names.length + 1);
    expect(all(".live-group > summary").map(summary => summary.textContent)).toEqual(options.slice(1));
    expect(options.slice(-3)).toEqual(["Demo (2)", "Demo (3)", "Demo (1)"]);
  });
}
