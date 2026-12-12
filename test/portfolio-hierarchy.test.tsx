import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, type ComponentProps } from "react";
import { Hierarchy } from "../src/ui/portfolio/hierarchy";
import { mountDom, type MountedDom } from "./fixtures/dom";

type Props = ComponentProps<typeof Hierarchy>;
let dom: MountedDom;
let writes: Parameters<Props["submit"]>[0][];
const root = { id: "P1", title: "Garden", lifecycle: "active" as const, parent: null,
  contributesTo: [], addGoals: ["G1"], excludeGoals: [], effectiveGoals: ["G1"] };
const projects = [root, { ...root, id: "P2", title: "Trees", parent: "P1", addGoals: [] },
  { ...root, id: "P3", title: "Seeds", parent: "P2", contributesTo: ["P1"], weights: { P1: 2, P2: 3 } }];
const records: Props["records"] = [{ id: "G1", title: "Harvest", source: "soma", kind: "goal", lifecycle: "active", share: [] }];

beforeEach(async () => {
  dom = mountDom(["FormData"]);
  writes = [];
  await act(async () => { dom.root.render(<Hierarchy editor={{ revision: "a".repeat(64) }} projects={projects} records={records}
    saving={false} inspect={() => {}} submit={async row => { writes.push(row); return true; }} />); });
});
afterEach(async () => { await dom.cleanup(); });
async function click(text: string) {
  const button = Array.from(dom.container.querySelectorAll("button")).find(b => b.textContent === text);
  if (!button) throw Error(text);
  await act(async () => { button.click(); });
}

test("tree collapse, graph navigation and cancellation leave the hierarchy alone", async () => {
  expect(dom.container.querySelectorAll(".project-row")).toHaveLength(3);
  await click("▾");
  expect(dom.container.querySelectorAll(".project-row")).toHaveLength(1);
  await click("▸");
  await click("P2 · Trees");
  expect(dom.container.querySelector(".project-graph strong")?.textContent).toBe("Trees");
  await click("Edit project");
  await click("Review changes");
  await click("Cancel");
  expect(writes).toEqual([]);
});

test("keyboard-accessible parent selection requires a preview and explicit confirmation", async () => {
  await click("P3Seeds");
  await click("Edit project");
  const parent = dom.container.querySelector<HTMLSelectElement>('select[name="parent"]')!;
  await act(async () => {
    parent.value = "P1";
    parent.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  await click("Review changes");
  expect(writes).toEqual([]);
  await click("Confirm changes");
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ id: "P3", parent: "P1", contributesTo: [], weights: { P1: 2 } });
  expect(writes[0]).not.toHaveProperty("effectiveGoals");
});

test("format upgrades require separate consent even after preview", async () => {
  await act(async () => { dom.root.render(<Hierarchy key="legacy" editor={{ revision: "a".repeat(64), requiresUpgrade: 1 }}
    projects={projects} records={records} saving={false} inspect={() => {}} submit={async row => { writes.push(row); return true; }} />); });
  await click("Edit project");
  await click("Review changes");
  await click("Confirm changes");
  expect(writes).toEqual([]);
  await act(async () => { dom.container.querySelector<HTMLInputElement>(".project-preview input")!.click(); });
  await click("Confirm changes");
  expect(writes).toHaveLength(1);
});

test("a read-only hierarchy cannot start a move or edit", async () => {
  await act(async () => { dom.root.render(<Hierarchy key="readonly" projects={projects} records={records}
    saving={false} inspect={() => {}} submit={async row => { writes.push(row); return true; }} />); });
  expect(dom.container.querySelector('[draggable="true"]')).toBeNull();
  expect(dom.container.textContent).not.toContain("New strategic project");
  expect(dom.container.textContent).not.toContain("Edit project");
});

test("a shared project is reachable from its secondary target without duplicating the tree", async () => {
  expect(dom.container.querySelectorAll(".project-row")).toHaveLength(3);
  await click("P3 · Seeds");
  expect(dom.container.querySelector(".project-graph strong")?.textContent).toBe("Seeds");
  expect(dom.container.querySelector(".project-graph")?.textContent).toContain("Additional contributionsP1 · Garden");
  expect(dom.container.querySelector(".project-graph")?.textContent).toContain("Excluded goals");
  expect(writes).toEqual([]);
});

test("an excluded goal remains inspectable without appearing as effective", async () => {
  const inspected: string[] = [];
  const child = { ...projects[1], excludeGoals: ["G1"], effectiveGoals: [] };
  await act(async () => { dom.root.render(<Hierarchy key="excluded" projects={[root, child]} records={records}
    saving={false} inspect={id => { inspected.push(id); }} submit={async row => { writes.push(row); return true; }} />); });
  await click("P2Trees");
  expect(dom.container.querySelector(".project-graph")?.textContent).toContain("Effective goalsNoneExcluded goalsG1 · Harvest");
  await click("G1 · Harvest");
  expect(inspected).toEqual(["G1"]);
  expect(writes).toEqual([]);
});

test("a rejected creation returns the draft and its editable project ID", async () => {
  await act(async () => { dom.root.render(<Hierarchy key="rejected" projects={projects} records={records}
    editor={{ revision: "e".repeat(64) }} saving={false} inspect={() => {}} submit={async () => false} />); });
  await click("New strategic project");
  const read = (name: string) => dom.container.querySelector<HTMLInputElement>('input[name="' + name + '"]');
  read("id")!.value = "P4";
  read("title")!.value = "Leaves";
  await click("Review changes");
  await click("Confirm changes");
  expect(read("id")?.value).toBe("P4");
  expect(read("title")?.value).toBe("Leaves");
});

test("contribution search mounts weights only for connected projects", async () => {
  await click("P2Trees");
  await click("Edit project");
  const weights = () => dom.container.querySelectorAll('input[name^="weight-"]');
  expect(weights()).toHaveLength(1);
  const picker = dom.container.querySelector<HTMLSelectElement>('select[name="contribution"]')!;
  await act(async () => {
    picker.value = "P3";
    picker.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  expect(weights()).toHaveLength(2);
  await click("Cancel");
  expect(writes).toEqual([]);
});

test("switching away from a parent and back keeps an edited weight in its own preview row", async () => {
  await click("P3Seeds");
  await click("Edit project");
  const parent = dom.container.querySelector<HTMLSelectElement>('select[name="parent"]')!;
  const field = () => dom.container.querySelector<HTMLInputElement>('input[name="weight-P2"]');
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    set.call(field(), "7.5");
    field()!.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  for (const id of ["", "P2"]) await act(async () => {
    parent.value = id;
    parent.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  expect(field()?.value).toBe("7.5");
  await click("Review changes");
  const weight = Array.from(dom.container.querySelectorAll("tbody tr")).find(row => row.querySelector("th")?.textContent === "Weight");
  expect(weight?.querySelector("td")?.textContent).toContain("P2 · 3");
  expect(weight?.querySelector("td:last-child")?.textContent).toContain("P2 · 7.5");
  await click("Confirm changes");
  expect(writes[0].weights?.P2).toBe(7.5);
});
