import { describe, expect, test } from "bun:test";
import { act } from "react";
import type { DeskItem, DeskView } from "@desk/types";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import { App } from "../src/ui/app";
import { en } from "../src/ui/i18n/en";
import { item, NOW, seededApp, view } from "./fixtures/desk";
import { mountDom } from "./fixtures/dom";

const NETWORK = en["error.network"];
const NOTE = { id: 7, text: "Call the bank", createdAt: NOW };

const reminder = (target: string | undefined): DeskItem =>
  item({ key: "reminder:12", kind: "reminder", title: "Water the plants", actions: [{ id: "reminder.done", role: "primary", wired: true, ...(target === undefined ? {} : { target }) }] });

function stack(initial: Partial<DeskView>): { client: MemoryClient; desk: { current: DeskView } } {
  const client = createMemoryClient();
  const desk = { current: view(initial) };
  seededApp(client, { desk: () => desk.current });
  return { client, desk };
}

async function withApp(client: MemoryClient, run: (container: HTMLElement) => Promise<void>): Promise<void> {
  const dom = mountDom();
  await act(async () => dom.root.render(<App client={client} />));
  try {
    await run(dom.container);
  } finally {
    await dom.cleanup();
  }
}

const reads = (client: MemoryClient) => client.calls.filter(call => call.name === "desk").length;
const sent = (client: MemoryClient) => client.calls.filter(call => call.name === "notes.done").map(call => call.args);
const byLabel = (scope: ParentNode, label: string) => scope.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const byText = (scope: ParentNode, text: string) => Array.from(scope.querySelectorAll("button")).filter(button => button.textContent === text);
const rail = (scope: ParentNode) => scope.querySelector("aside.rail")!;
const alert = (scope: ParentNode) => Array.from(scope.querySelectorAll('[role="alert"]')).map(node => node.textContent);

describe("Keep in mind", () => {
  test("the rail lists Cortex's notes with a Put away button for each", () => withApp(stack({ notes: [NOTE] }).client, async container => {
    expect(rail(container).textContent).toContain("Keep in mind");
    expect(rail(container).textContent).toContain("Call the bank");
    expect(byLabel(rail(container), "Put away Call the bank")?.textContent).toBe("Put away");
  }));

  test("with no notes, or notes absent, there is no Keep in mind heading", async () => {
    await withApp(stack({ notes: [] }).client, async container => { expect(rail(container).textContent).not.toContain("Keep in mind"); });
    await withApp(stack({}).client, async container => { expect(rail(container).textContent).not.toContain("Keep in mind"); });
  });

  test("Put away sends the note id as a number and reads the Desk again; the note is gone", () => {
    const { client, desk } = stack({ notes: [NOTE] });
    client.seed("notes.done", () => { desk.current = view({ notes: [] }); return { ok: true, data: { ok: true } }; });
    return withApp(client, async container => {
      const before = reads(client);
      await act(async () => byLabel(container, "Put away Call the bank")!.click());
      expect(sent(client)).toEqual([[7]]);
      expect(reads(client)).toBe(before + 1);
      expect(rail(container).textContent).not.toContain("Call the bank");
    });
  });

  test("a note already gone shows Cortex's text and the Desk is read again, so the stale row goes", () => {
    const { client, desk } = stack({ notes: [NOTE] });
    client.seed("notes.done", () => { desk.current = view({ notes: [] }); return { ok: false, status: 404, message: "That reminder or note is already gone." }; });
    return withApp(client, async container => {
      const before = reads(client);
      await act(async () => byLabel(container, "Put away Call the bank")!.click());
      expect(reads(client)).toBe(before + 1);
      expect(alert(rail(container))).toEqual(["That reminder or note is already gone."]);
      expect(rail(container).textContent).not.toContain("Call the bank");
    });
  });

  for (const [name, answer, shown] of [
    ["no answer", { ok: false, status: 0, message: null }, NETWORK],
    ["a server error", { ok: false, status: 503, message: "The Desk is busy." }, "The Desk is busy."],
  ] as const) {
    test(`on ${name} the note stays, the error shows and the button works again`, () => {
      const { client } = stack({ notes: [NOTE] });
      client.seed("notes.done", answer);
      return withApp(client, async container => {
        const before = reads(client);
        await act(async () => byLabel(container, "Put away Call the bank")!.click());
        expect(reads(client)).toBe(before);
        expect(rail(container).textContent).toContain("Call the bank");
        expect(alert(rail(container))).toEqual([shown]);
        const button = byLabel(container, "Put away Call the bank")!;
        expect(button.disabled).toBe(false);
        await act(async () => button.click());
        expect(sent(client)).toEqual([[7], [7]]);
      });
    });
  }
});

describe("a due reminder card", () => {
  test("has a primary Done that sends the reminder's note id and reads the Desk again", () => {
    const { client, desk } = stack({ items: [reminder("12")] });
    client.seed("notes.done", () => { desk.current = view(); return { ok: true, data: { ok: true } }; });
    return withApp(client, async container => {
      const [done] = byText(container, "Done");
      expect(done?.className).toBe("btn pri");
      const before = reads(client);
      await act(async () => done.click());
      expect(sent(client)).toEqual([[12]]);
      expect(reads(client)).toBe(before + 1);
      expect(container.textContent).not.toContain("Water the plants");
    });
  });

  for (const target of [undefined, "", "0", "-3", "1.5", "abc", "12x"]) {
    test(`shows no Done for target ${JSON.stringify(target)}`, () => withApp(stack({ items: [reminder(target)] }).client, async container => {
      expect(container.textContent).toContain("Water the plants");
      expect(byText(container, "Done")).toEqual([]);    }));
  }

  test("a reminder already gone reads the Desk again, so the stale card goes", () => {
    const { client, desk } = stack({ items: [reminder("12")] });
    client.seed("notes.done", () => { desk.current = view(); return { ok: false, status: 404, message: "That reminder or note is already gone." }; });
    return withApp(client, async container => {
      const before = reads(client);
      await act(async () => byText(container, "Done")[0].click());
      expect(reads(client)).toBe(before + 1);
      expect(container.textContent).not.toContain("Water the plants");
    });
  });

  test("while the Desk still serves a reminder Cortex calls gone, the card shows Cortex's text", () => {
    const { client } = stack({ items: [reminder("12")] });
    client.seed("notes.done", { ok: false, status: 404, message: "That reminder or note is already gone." });
    return withApp(client, async container => {
      await act(async () => byText(container, "Done")[0].click());
      expect(alert(container)).toContain("That reminder or note is already gone.");
    });
  });

  test("a failed Done keeps the card, shows the error and works again", () => {
    const { client } = stack({ items: [reminder("12")] });
    client.seed("notes.done", { ok: false, status: 0, message: null });
    return withApp(client, async container => {
      await act(async () => byText(container, "Done")[0].click());
      expect(container.textContent).toContain("Water the plants");
      expect(alert(container)).toContain(NETWORK);
      const [again] = byText(container, "Done");
      expect(again?.disabled).toBe(false);
      await act(async () => again.click());
      expect(sent(client)).toEqual([[12], [12]]);
    });
  });
});
