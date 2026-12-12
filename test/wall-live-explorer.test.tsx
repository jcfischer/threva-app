import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { LiveWorkSnapshot } from "@desk/types";
import { createI18n } from "../src/ui/i18n";
import { LivePreferences } from "../src/ui/wall/live-preferences";
import { LiveExplorer } from "../src/ui/wall/live-explorer";
import { mountLiveWall } from "./fixtures/wall-live-dom";
import { decisionSnapshot, uncoveredSnapshot } from "./fixtures/wall-live-work";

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

let dom: ReturnType<typeof mountLiveWall>;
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

beforeEach(() => {
  dom = mountLiveWall(fixture);
});

afterEach(async () => {
  await dom.cleanup();
});

test("project and session groups follow IDs, retaining both cross-session children and an independent root", async () => {
  await dom.render();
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
  expect(window.location.href).toBe(dom.url);
});

test("privacy levels apply to waits, aria labels, expanded runs and validated links", async () => {
  await dom.render();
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
  expect(find(".live-tree a")).toBeNull();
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

test("only detail and grouping persist across loss, P, reveal and return", async () => {
  await dom.render("de");
  await navigate();
  await grouping("session");
  await detail("rich");
  await filter("p1");
  await click(".live-inspect");
  await click(".live-tree .live-tree .btn");
  expect(find(".live-pin").textContent).toContain("Check sizing");
  await dom.refresh(uncoveredSnapshot);
  expect(find(".live-pin").textContent).toContain(createI18n("de").t("wall.live.missing"));
  expect(dom.container.innerHTML).not.toMatch(/Review layout|Check sizing|First child activity/);
  await dom.refresh(fixture);
  await click(".live-inspect");
  await act(async () => window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "p" })));
  expect(find(".wall-live")).toBeNull();
  expect(dom.container.innerHTML).not.toMatch(/Review layout|Check sizing|conversation=/);
  expect(window.localStorage.length).toBe(2);
  expect(window.localStorage.getItem("threva.wall.pin")).toBeNull();
  expect(window.localStorage.getItem("threva.wall.detail")).toBe("rich");
  expect(window.localStorage.getItem("threva.wall.group")).toBe("session");
  await click(".wall-curtain button");
  await navigate();
  expect(all(".live-group")).toHaveLength(3);
  expect(all(".live-inspect[aria-expanded=true]")).toHaveLength(0);
  expect(find(".live-pin")).toBeNull();
  expect(window.localStorage.getItem("threva.wall.pin")).toBeNull();
  expect(window.location.href).toBe(dom.url);
});

test("filtering uses every run's project ID and promotes children whose parent is filtered out", async () => {
  dom.seed({ ...fixture, runs: [parent, { ...child, projectId: "p2", project: "Demo" }] });
  await dom.render();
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

test("blocked storage cannot restore Rich or retain the selected pin on reveal", async () => {
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => key === "threva.wall.detail" ? "rich" : null,
      setItem() { throw new Error("Storage denied"); },
    },
  });
  await dom.render();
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
  expect(find(".live-pin")).toBeNull();
  expect(find(".live-group > summary").textContent).toContain("Session");
});

for (const locale of ["en", "de"] as const) {
  test(`project headings and options distinguish fallback names and literal numbered labels (${locale})`, async () => {
    const { t } = createI18n(locale);
    const names = [undefined, t("wall.live.unnamed", { number: 1 }), t("wall.live.ungrouped"), undefined,
      t("wall.live.all"), "Demo", "Demo", "Demo (1)"];
    dom.seed({ ...fixture, spotlightRunId: null, runs: names.map((project, index) => ({
      ...parent, id: `r${index}`, projectId: index === 3 ? undefined : `p${index}`, project,
    })) });
    await dom.render(locale);
    await navigate();
    const options = all(".live-filters label:last-child option").map(option => option.textContent);
    expect(new Set(options).size).toBe(names.length + 1);
    expect(all(".live-group > summary").map(summary => summary.textContent)).toEqual(options.slice(1));
    expect(options.slice(-3)).toEqual(["Demo (2)", "Demo (3)", "Demo (1)"]);
  });
}
