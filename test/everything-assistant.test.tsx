import { describe, expect, test } from "bun:test";
import { act } from "react";
import { EditorView } from "@codemirror/view";
import { newRequestId, type Result } from "@desk/client";
import { createMemoryClient, type Answer } from "@desk/memory-client";
import { AssistantNotes, askAssistant, findPassage, layoutNotes, lineAbove, pageAfterKeep, pageAfterReplace, type OpenNote } from "../src/ui/everything/assistant";
import { NotePage } from "../src/ui/everything/page";
import { row } from "./fixtures/outline";
import { CODEMIRROR_GLOBALS, mountDom } from "./fixtures/dom";

const memoryStorage = () => {
  const kept = new Map<string, string>();
  return { kept, getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); }, removeItem: (key: string) => { kept.delete(key); } };
};
const note = (extra: Partial<OpenNote> = {}): OpenNote => ({ id: "n1", kind: "answer", question: "what is missing?", passage: "The plan", reply: "Add a date.\n\nAnd an owner.", at: "2026-11-14T10:00:00Z", ...extra });

describe("the page seam", () => {
  test("finds a passage by its quoted text and the nearest line with text above a line", () => {
    expect(findPassage("One\nThe plan\nTwo", "The plan")).toEqual({ from: 4, to: 12 });
    expect(findPassage("One\n The plan \nTwo", " The plan\n")).toEqual({ from: 5, to: 13 });
    expect(findPassage("One", "Gone")).toBeNull();
    expect(findPassage("One", null)).toBeNull();
    expect(lineAbove("A\n\n  B  \n\n/ q", 11)).toBe("B");
    expect(lineAbove("/ q", 0)).toBeNull();
  });

  test("Keep writes a marked quote below the line of the passage, or at the end when it is gone", () => {
    expect(pageAfterKeep("The plan\nNext", note(), "Mira", "2026-11-14")).toBe("The plan\n\n> **Mira, 2026-11-14**\n> Add a date.\n>\n> And an owner.\n\nNext");
    expect(pageAfterKeep("The plan", note(), "Mira", "2026-11-14")).toBe("The plan\n\n> **Mira, 2026-11-14**\n> Add a date.\n>\n> And an owner.");
    expect(pageAfterKeep("The plan\n\nNext", note(), "Mira", "2026-11-14")).toBe("The plan\n\n> **Mira, 2026-11-14**\n> Add a date.\n>\n> And an owner.\n\nNext");
    expect(pageAfterKeep("Other", note(), "Mira", "2026-11-14").startsWith("Other\n\n> **Mira, 2026-11-14**")).toBe(true);
    expect(pageAfterKeep("", note({ passage: null }), "Mira", "2026-11-14")).toBe("> **Mira, 2026-11-14**\n> Add a date.\n>\n> And an owner.");
  });

  test("Replace puts the new text in place of the passage and refuses a passage that is gone", () => {
    const shorter = note({ kind: "shorten", replacement: "Plan" });
    expect(pageAfterReplace("A\nThe plan\nB", shorter)).toBe("A\nPlan\nB");
    expect(pageAfterReplace("A", shorter)).toBeNull();
  });

  test("margin notes stand at their passage, are pushed down when they overlap, and a note without a place stands last", () => {
    const { tops, bottom } = layoutNotes([
      { id: "lost", top: null, height: 20 }, { id: "b", top: 50, height: 40 }, { id: "a", top: 10, height: 50 }, { id: "c", top: 300, height: 10 },
    ]);
    expect(tops).toEqual({ a: 10, b: 68, c: 300, lost: 318 });
    expect(bottom).toBe(338);
    expect(layoutNotes([]).bottom).toBe(0);
  });
});

describe("asking", () => {
  const answering = (answer: Answer) => {
    const client = createMemoryClient();
    client.seed("outline.ask", answer);
    return client;
  };

  test("sends the act's request id with the line above as passage and reads the reply", async () => {
    const client = answering({ ok: true, data: { ok: true, reply: "Add a date." } });
    const requestId = newRequestId();
    expect(await askAssistant({ client, row: "r", kind: "answer", question: "what?", passage: "The plan", requestId })).toEqual({ ok: true, reply: "Add a date." });
    expect(client.calls).toEqual([{ name: "outline.ask", args: [{ row: "r", kind: "answer", question: "what?", passage: "The plan" }, requestId] }]);
  });

  test("a shorten asks with the passage only and returns the replacement", async () => {
    const client = answering({ ok: true, data: { ok: true, reply: "Shorter.", replacement: "Plan" } });
    expect(await askAssistant({ client, row: "r", kind: "shorten", question: "ignored", passage: "The plan", requestId: newRequestId() })).toEqual({ ok: true, reply: "Shorter.", replacement: "Plan" });
    expect(Object.keys(client.calls[0]!.args[0] as Record<string, unknown>).sort()).toEqual(["kind", "passage", "row"]);
  });

  test("a refusal gives Cortex's own message and an unreadable answer gives none", async () => {
    expect(await askAssistant({ client: answering({ ok: false, message: "No model.", status: 503 }), row: "r", kind: "answer", question: "q", requestId: newRequestId() })).toEqual({ ok: false, message: "No model.", status: 503 });
    expect(await askAssistant({ client: answering({ ok: true, data: { ok: true } }), row: "r", kind: "answer", question: "q", requestId: newRequestId() })).toEqual({ ok: false, message: null, status: 200 });
  });
});

describe("open notes", () => {
  test("a refused write reports false and a change reaches subscribers", () => {
    const seen: string[] = [];
    const stop = AssistantNotes.subscribe(row => seen.push(row));
    const full = new AssistantNotes({ getItem: () => null, setItem: () => { throw new Error("quota"); }, removeItem: () => {} });
    expect(full.add("r", note())).toBe(false);
    expect(seen).toEqual([]);
    expect(new AssistantNotes(memoryStorage()).add("r", note())).toBe(true);
    expect(seen).toEqual(["r"]);
    stop();
  });

  test("stay in storage per row until dismissed, and unreadable storage gives none", () => {
    const storage = memoryStorage();
    const notes = new AssistantNotes(storage);
    notes.add("r", note());
    notes.add("r", note({ id: "n2", kind: "shorten", replacement: "Plan" }));
    expect(new AssistantNotes(storage).list("r").map(item => item.id)).toEqual(["n1", "n2"]);
    expect(notes.list("other")).toEqual([]);
    notes.remove("r", "n1");
    expect(notes.list("r").map(item => item.id)).toEqual(["n2"]);
    notes.remove("r", "n2");
    expect(storage.kept.size).toBe(0);
    storage.setItem("threva.everything.assistant.r", "{oops");
    expect(notes.list("r")).toEqual([]);
  });
});

const RICH = CODEMIRROR_GLOBALS;

async function surface(run: (container: HTMLElement, render: (element: React.ReactNode) => Promise<void>) => Promise<void>) {
  const { root, container, cleanup } = mountDom(RICH);
  try { await run(container, async element => { await act(async () => root.render(element)); }); }
  finally {
    await cleanup();
  }
}

function page(options: { answer?: Answer; storage?: ReturnType<typeof memoryStorage> } = {}) {
  const saves: string[] = [];
  const storage = options.storage ?? memoryStorage();
  const client = createMemoryClient();
  client.seed("outline.ask", options.answer ?? { ok: true, data: { ok: true, reply: "Add a date." } });
  const element = (text: string, assistantName?: string) => <NotePage row={row("r", { title: "Write" })} text={text} place={null} notice={null} client={client} notes={new AssistantNotes(storage)} assistantName={assistantName}
    onType={() => {}} onLeave={next => saves.push(next)} />;
  return { client, saves, storage, element };
}

const enter = (content: HTMLElement) => content.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
const askLine = async (editor: EditorView, content: HTMLElement) => {
  await act(async () => { editor.focus(); editor.dispatch({ selection: { anchor: editor.state.doc.line(2).to } }); enter(content); });
  await flush();
};

describe("the assistant on a page", () => {
  test("Enter on an addressed line removes it, asks with the line above, keeps the cursor and shows the answer in the margin", async () => surface(async (container, render) => {
    const subject = page();
    await render(subject.element("The plan\n\n/ what is missing?\nMore", "Mira"));
    const content = container.querySelector<HTMLElement>(".cm-content")!;
    const editor = EditorView.findFromDOM(content)!;
    expect(container.querySelector(".cm-thread-addressed")?.getAttribute("data-hint")).toBe("Enter sends this line to Mira");
    const at = editor.state.doc.line(3).to;
    await act(async () => { editor.focus(); editor.dispatch({ selection: { anchor: at } }); enter(content); });
    expect(editor.state.doc.toString()).toBe("The plan\n\nMore");
    expect(editor.state.selection.main.head).toBe(10);
    await flush();
    expect(subject.client.calls).toEqual([{ name: "outline.ask", args: [{ row: "r", kind: "answer", question: "what is missing?", passage: "The plan" }, expect.any(String)] }]);
    expect(container.querySelector(".assist-note")?.textContent).toContain("Add a date.");
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(new AssistantNotes(subject.storage).list("r")).toHaveLength(1);
    expect(container.querySelector(".cm-assist-passage")?.textContent).toBe("The plan");
    expect(editor.state.doc.toString()).toBe("The plan\n\nMore");
  }));

  test("an answer that arrives after the page closed is still stored for the row", async () => surface(async (container, render) => {
    let answer: (result: Result<unknown>) => void = () => {};
    const subject = page({ answer: () => new Promise<Result<unknown>>(resolve => { answer = resolve; }) });
    await render(subject.element("The plan\n/ what?\nMore"));
    const content = container.querySelector<HTMLElement>(".cm-content")!;
    const editor = EditorView.findFromDOM(content)!;
    await act(async () => { editor.focus(); editor.dispatch({ selection: { anchor: editor.state.doc.line(2).to } }); enter(content); });
    await render(<div />);
    answer({ ok: true, data: { ok: true, reply: "Add a date." } });
    await flush();
    expect(new AssistantNotes(subject.storage).list("r").map(item => item.reply)).toEqual(["Add a date."]);
  }));

  test("Keep writes the quote into the page and saves it; Dismiss changes nothing and sends nothing", async () => surface(async (container, render) => {
    const storage = memoryStorage();
    const notes = new AssistantNotes(storage);
    notes.add("r", note({ id: "keep" }));
    notes.add("r", note({ id: "drop", passage: "More", reply: "Nope." }));
    const subject = page({ storage });
    await render(subject.element("The plan\nMore", "Mira"));
    const buttons = () => [...container.querySelectorAll<HTMLButtonElement>(".assist-note button")];
    expect(buttons().map(button => button.textContent)).toEqual(["Keep", "Dismiss", "Keep", "Dismiss"]);
    await act(async () => buttons()[3]!.click());
    expect(subject.client.calls).toHaveLength(0);
    expect(subject.saves).toHaveLength(0);
    expect(notes.list("r").map(item => item.id)).toEqual(["keep"]);
    await act(async () => buttons()[0]!.click());
    const editor = EditorView.findFromDOM(container.querySelector<HTMLElement>(".cm-content")!)!;
    expect(editor.state.doc.toString()).toBe("The plan\n\n> **Mira, " + new Date().toLocaleDateString("sv") + "**\n> Add a date.\n>\n> And an owner.\n\nMore");
    expect(subject.saves.at(-1)).toBe(editor.state.doc.toString());
    expect(container.querySelector(".assist-note")).toBeNull();
    expect(container.querySelector(".cm-assist-quote")).not.toBeNull();
    expect(notes.list("r")).toEqual([]);
  }));

  test("a refused ask shows Cortex's message below the editor, puts the line back, and the next ask uses a new request id", async () => surface(async (container, render) => {
    const subject = page({ answer: { ok: false, message: "That row is not in the outline.", status: 404 } });
    await render(subject.element("The plan\n/ what?\nMore"));
    const content = container.querySelector<HTMLElement>(".cm-content")!;
    const editor = EditorView.findFromDOM(content)!;
    await askLine(editor, content);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("That row is not in the outline.");
    expect(editor.state.doc.toString()).toBe("The plan\n/ what?\nMore");
    expect(container.querySelector(".assist-note")).toBeNull();
    await askLine(editor, content);
    const ids = subject.client.calls.map(call => call.args[1]);
    expect(ids).toHaveLength(2);
    expect(ids[1]).not.toBe(ids[0]);
  }));

  test("an ask pressed while another is in flight is not sent again, says nothing and puts its line back", async () => surface(async (container, render) => {
    let release: (result: Result<unknown>) => void = () => {};
    const subject = page({ answer: () => new Promise<Result<unknown>>(resolve => { release = resolve; }) });
    await render(subject.element("First\n/ one?\nSecond\n/ two?"));
    const content = container.querySelector<HTMLElement>(".cm-content")!;
    const editor = EditorView.findFromDOM(content)!;
    await askLine(editor, content);
    expect(subject.client.calls).toHaveLength(1);
    expect(editor.state.doc.toString()).toBe("First\nSecond\n/ two?");
    await act(async () => { editor.dispatch({ selection: { anchor: editor.state.doc.line(3).to } }); enter(content); });
    await flush();
    expect(subject.client.calls).toHaveLength(1);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(editor.state.doc.toString()).toBe("First\nSecond\n/ two?");
    release({ ok: true, data: { ok: true, reply: "Add a date." } });
    await flush();
    expect(container.querySelector(".assist-note")?.textContent).toContain("Add a date.");
    expect(new AssistantNotes(subject.storage).list("r").map(item => item.passage)).toEqual(["First"]);
  }));

  test("an ask that got no response is sent again with the same request id", async () => surface(async (container, render) => {
    const subject = page({ answer: { ok: false, message: null, status: 0 } });
    await render(subject.element("The plan\n/ what?\nMore"));
    const content = container.querySelector<HTMLElement>(".cm-content")!;
    const editor = EditorView.findFromDOM(content)!;
    await askLine(editor, content);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Cortex is not reachable. Threva keeps what it last saw and tries again.");
    expect(editor.state.doc.toString()).toBe("The plan\n/ what?\nMore");
    await askLine(editor, content);
    const ids = subject.client.calls.map(call => call.args[1]);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBeString();
    expect(ids[1]).toBe(ids[0]);
  }));

  test("a note with a replacement shows both texts and Replace is disabled when the passage is gone", async () => surface(async (container, render) => {
    const storage = memoryStorage();
    new AssistantNotes(storage).add("r", note({ kind: "shorten", replacement: "Plan", reply: "Shorter." }));
    const subject = page({ storage });
    await render(subject.element("The plan here"));
    expect(container.querySelector(".assist-old")?.textContent).toContain("The plan");
    expect(container.querySelector(".assist-new")?.textContent).toContain("Plan");
    const replace = () => [...container.querySelectorAll<HTMLButtonElement>(".assist-note button")].find(button => button.textContent === "Replace")!;
    expect(replace().disabled).toBe(false);
    await act(async () => replace().click());
    const editor = EditorView.findFromDOM(container.querySelector<HTMLElement>(".cm-content")!)!;
    expect(editor.state.doc.toString()).toBe("Plan here");
    expect(subject.saves.at(-1)).toBe("Plan here");
    new AssistantNotes(storage).add("r", note({ id: "n9", kind: "shorten", replacement: "Plan", passage: "Vanished" }));
    await render(<div>{subject.element("Plan here")}</div>);
    expect(replace().disabled).toBe(true);
  }));
});

test("the margin's buttons follow the editor in the tab order", async () => {
  const storage = memoryStorage();
  new AssistantNotes(storage).add("r", note());
  const { element } = page({ storage });
  await surface(async (container, render) => {
    await render(element("The plan"));
    const editor = container.querySelector(".cm-content")!;
    const buttons = [...container.querySelectorAll(".assist-margin button")];
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) expect(editor.compareDocumentPosition(button) & window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
