import { expect, test } from "bun:test";
import { act } from "react";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import { App } from "../src/ui/app";
import { STARTED, DAY, seededApp, TANA_URL, tanaDay, tanaDesk, view } from "./fixtures/desk";
import { mountDom, type MountedDom } from "./fixtures/dom";

async function open(client: MemoryClient): Promise<MountedDom> {
  const dom = mountDom();
  await act(async () => dom.root.render(<App client={client} />));
  return dom;
}

const buttons = (scope: ParentNode, text: string) => Array.from(scope.querySelectorAll("button")).filter(button => button.textContent === text);

async function click(scope: ParentNode, text: string): Promise<void> {
  const [button] = buttons(scope, text);
  expect(button).toBeDefined();
  await act(async () => button.click());
}

const READS = new Set(["contract", "desk", "studio", "rules", "myDay"]);
const writes = (client: MemoryClient, from: number) => client.calls.slice(from).filter(call => !READS.has(call.name)).map(call => [call.name, call.args[0], call.args[1]]);

const links = (scope: ParentNode) => Array.from(scope.querySelectorAll("a")).map(a => ({ text: a.textContent, href: a.getAttribute("href") }));

function tanaClient(desk = tanaDesk()): MemoryClient {
  const client = createMemoryClient();
  seededApp(client, { desk, myDay: tanaDay() });
  return client;
}

async function withApp(client: MemoryClient, run: (container: HTMLElement) => Promise<void>): Promise<void> {
  const dom = await open(client);
  try {
    await run(dom.container);
  } finally {
    await dom.cleanup();
  }
}

test("in Everything a Tana row carries the mark and Open in Tana; a row without url has the mark only; a plain row neither", () => withApp(tanaClient(), async container => {
  await click(container, "Everything");
  await click(container, "Work");
  const group = container.querySelector('[data-row="ext-group:tana"]')!;
  expect(group.querySelector(".source-mark")?.textContent).toBe("Tana");
  expect(group.querySelector("a")).toBeNull();
  const plain = container.querySelector('[data-row="plain"]')!;
  expect(plain.querySelector(".source-mark")).toBeNull();
  expect(links(plain)).toEqual([]);
  await click(container, "From Tana");
  const tana = container.querySelector('[data-row="ext:tana:tanaNode1"]')!;
  expect(tana.querySelector(".source-mark")?.textContent).toBe("Tana");
  expect(links(tana)).toEqual([{ text: "Open in Tana", href: TANA_URL }]);
  const bare = container.querySelector('[data-row="ext:tana:tanaNode2"]')!;
  expect(bare.querySelector(".source-mark")?.textContent).toBe("Tana");
  expect(bare.querySelector("a")).toBeNull();
}));

test("a Tana row's time popover shows the due date without an editor and says it is set in Tana", () => withApp(tanaClient(), async container => {
  await click(container, "Everything");
  await click(container, "Work");
  await click(container, "From Tana");
  const margin = container.querySelector<HTMLButtonElement>('[data-row="ext:tana:tanaNode1"] .time-margin button')!;
  await act(async () => margin.click());
  const dialog = container.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("Due Sun, Nov 15, 2026");
  expect(dialog.textContent).toContain("The due date is set in Tana.");
  const inputs = Array.from(dialog.querySelectorAll("input")).map(input => input.closest("label")?.textContent ?? "");
  expect(inputs.some(label => /due/i.test(label))).toBe(false);
  expect(inputs.length).toBeGreaterThan(0);
}));

test("a Tana row's page shows its note read-only, offers no title or note editor, and links to Tana", () => withApp(tanaClient(), async container => {
  await click(container, "Everything");
  await click(container, "Work");
  await click(container, "From Tana");
  await click(container, "Call the printer");
  expect(container.querySelector("h2")?.textContent).toBe("Call the printer");
  expect(container.querySelector(".note-page")).toBeNull();
  expect(container.querySelector("textarea, [contenteditable=true], .cm-editor")).toBeNull();
  expect(Array.from(container.querySelectorAll("input")).some(input => input.value === "Call the printer")).toBe(false);
  const note = container.querySelector(".source-note")!;
  expect(note.textContent).toContain("Ask about the proof for the flyer.");
  expect(note.querySelector("strong")?.textContent).toBe("proof");
  expect(note.textContent).toContain("The title and note are set in Tana. Change them there.");
  expect(container.querySelector(".time-section")?.textContent).toContain("The due date is set in Tana.");
  expect(links(container.querySelector(".source-line")!)).toEqual([{ text: "Open in Tana", href: TANA_URL }]);
}));

test("Done on a Tana row in Everything sends the same complete as on a plain row, and nothing else", async () => {
  const client = tanaClient();
  client.seed("myDay.change", { ok: true, data: { view: tanaDay() } });
  await withApp(client, async container => {
    await click(container, "Everything");
    await click(container, "Work");
    let before = client.calls.length;
    await click(container.querySelector('[data-row="plain"]')!, "Done");
    expect(writes(client, before)).toEqual([["myDay.change", DAY, { op: "outline-complete", revision: 3, id: "plain", confirm: true }]]);
    await click(container, "From Tana");
    before = client.calls.length;
    await click(container.querySelector('[data-row="ext:tana:tanaNode1"]')!, "Done");
    expect(writes(client, before)).toEqual([["myDay.change", DAY, { op: "outline-complete", revision: 3, id: "ext:tana:tanaNode1", confirm: true }]]);
  });
});

test("on the Day, the Tana task card has the mark and Open in Tana, and Done sends only { op: \"done\", id }", async () => {
  const client = tanaClient();
  client.seed("myDay.change", { ok: true, data: { view: tanaDay() } });
  await withApp(client, async container => {
    const card = Array.from(container.querySelectorAll(".card")).find(el => el.textContent?.includes("Call the printer"))!;
    expect(card).toBeDefined();
    expect(card.querySelector(".source-mark")?.textContent).toBe("Tana");
    expect(links(card)).toEqual([{ text: "Open in Tana", href: TANA_URL }]);
    const before = client.calls.length;
    await click(card, "Done");
    expect(writes(client, before)).toEqual([["myDay.change", DAY, { op: "done", id: "ext:tana:tanaNode1" }]]);
  });
});

test("a plain task card on the Day is unchanged: no mark, no link", () => withApp(tanaClient(view({ myDay: { ...STARTED, date: DAY, items: [{ task: { id: "plain", title: "Book the room" }, areaTitle: "Work" }] } })), async container => {
  const card = Array.from(container.querySelectorAll(".card")).find(el => el.textContent?.includes("Book the room"))!;
  expect(card).toBeDefined();
  expect(card.querySelector(".source-mark")).toBeNull();
  expect(card.querySelector("a")).toBeNull();
}));

test("in the Week view a dated Tana row carries the mark and Open in Tana; the plain row does not", () => withApp(tanaClient(), async container => {
  await click(container, "Week");
  const tana = Array.from(container.querySelectorAll(".week-item")).find(el => el.textContent?.includes("Call the printer"))!;
  expect(tana.querySelector(".source-mark")?.textContent).toBe("Tana");
  expect(links(tana)).toEqual([{ text: "Open in Tana", href: TANA_URL }]);
  const plain = Array.from(container.querySelectorAll(".week-item")).find(el => el.textContent?.includes("Book the room"))!;
  expect(plain.querySelector(".source-mark")).toBeNull();
  expect(plain.querySelector("a")).toBeNull();
}));
