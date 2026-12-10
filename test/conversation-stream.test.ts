import { describe, expect, test } from "bun:test";
import type { ConversationEntry, ConversationResponseUpdate } from "@desk/types";
import { EMPTY_STREAM, parseUpdate, streamReducer, type StreamAction, type StreamState } from "../src/ui/conversation/stream";

const said = (id: string, text: string): ConversationEntry => ({ id, kind: "message", role: "user", text });
const answered = (id: string, text: string): ConversationEntry => ({ id, kind: "message", role: "assistant", text });
const update = (fields: Partial<ConversationResponseUpdate>): StreamAction => ({ type: "update", update: { cursor: 1, generation: "g1", working: true, ...fields } });
const run = (...actions: StreamAction[]): StreamState => actions.reduce(streamReducer, EMPTY_STREAM);

describe("live text", () => {
  test("text sets the answer so far and append grows it for the same generation", () => {
    const state = run(
      update({ entries: [said("1", "Explain SSE")], text: "Server-sent" }),
      update({ append: " events" }),
      update({ append: " stream." }),
    );
    expect(state.liveText).toBe("Server-sent events stream.");
    expect(state.entries).toEqual([said("1", "Explain SSE")]);
    expect(state.connected).toBe(true);
  });

  test("an append for another generation starts a new text", () => {
    const state = run(update({ text: "First" }), update({ generation: "g2", append: "Second" }));
    expect(state.liveText).toBe("Second");
    expect(state.generation).toBe("g2");
  });

  test("text replaces the answer so far, and null text clears it", () => {
    expect(run(update({ text: "Draft one" }), update({ text: "Draft two" })).liveText).toBe("Draft two");
    expect(run(update({ text: "Draft one" }), update({ text: null })).liveText).toBeNull();
  });

  test("an update without text or append keeps the answer so far", () => {
    expect(run(update({ text: "Halfway" }), update({})).liveText).toBe("Halfway");
  });

  test("an answer already over when the stream opens is not shown again", () => {
    const state = run(update({ cursor: 2, working: false, entries: [said("1", "Hi"), answered("2", "Hello.")], text: "Hello." }));
    expect(state.liveText).toBeNull();
    expect(state.entries).toEqual([said("1", "Hi"), answered("2", "Hello.")]);
  });
});

describe("the saved answer replaces the live one", () => {
  test("an assistant entry newer than the cursor the text began at clears the live text", () => {
    const state = run(
      update({ cursor: 1, entries: [said("1", "Explain SSE")], text: "Server-sent" }),
      update({ append: " events." }),
      update({ cursor: 2, working: false, entries: [answered("2", "Server-sent events.")] }),
    );
    expect(state.liveText).toBeNull();
    expect(state.entries.map((entry) => entry.text)).toEqual(["Explain SSE", "Server-sent events."]);
  });

  test("text for the replaced generation that arrives later does not show twice", () => {
    const state = run(
      update({ cursor: 1, text: "Server-sent" }),
      update({ cursor: 2, entries: [answered("2", "Server-sent events.")] }),
      update({ cursor: 2, append: " events." }),
    );
    expect(state.liveText).toBeNull();
  });

  test("a saved answer older than the live text keeps it", () => {
    const state = run(update({ cursor: 2, entries: [said("1", "Hi"), answered("2", "Hello.")] }), update({ cursor: 3, entries: [said("3", "More")], text: "Sure" }), update({ cursor: 3, entries: [answered("2", "Hello.")] }));
    expect(state.liveText).toBe("Sure");
  });

  test("a new generation after a saved answer streams on", () => {
    const state = run(update({ cursor: 1, text: "One" }), update({ cursor: 2, generation: "g2", entries: [answered("2", "One")], text: "Two" }));
    expect(state.liveText).toBe("Two");
    expect(state.entries).toEqual([answered("2", "One")]);
  });
});

describe("working", () => {
  test("follows the newest update and ignores an update behind the cursor", () => {
    expect(run(update({ cursor: 1, working: true })).working).toBe(true);
    expect(run(update({ cursor: 3, working: false }), update({ cursor: 1, working: true })).working).toBe(false);
  });
});

describe("losing the stream", () => {
  test("lost marks the stream disconnected and keeps the text until a poll brings the saved answer", () => {
    const lost = run(update({ cursor: 1, entries: [said("1", "Explain SSE")], text: "Server-sent" }), { type: "lost" });
    expect(lost.connected).toBe(false);
    expect(lost.working).toBe(false);
    expect(lost.liveText).toBe("Server-sent");
    const polled = streamReducer(lost, { type: "history", entries: [said("1", "Explain SSE"), answered("2", "Server-sent events.")] });
    expect(polled.liveText).toBeNull();
    expect(polled.entries.map((entry) => entry.id)).toEqual(["1", "2"]);
  });

  test("a poll keeps an entry the stream saved after the poll was read", () => {
    const state = run(update({ cursor: 2, entries: [said("1", "Hi"), answered("2", "Hello.")] }), { type: "history", entries: [said("1", "Hi")] });
    expect(state.entries.map((entry) => entry.id)).toEqual(["1", "2"]);
  });

  test("reset forgets everything", () => {
    expect(run(update({ text: "x" }), { type: "reset" })).toEqual(EMPTY_STREAM);
  });
});

describe("reading an update", () => {
  test("accepts a ConversationResponseUpdate", () => {
    const data = { cursor: 3, generation: "g1", working: true, append: "more", entries: [answered("3", "Hi")] };
    expect(parseUpdate(JSON.stringify(data))).toEqual(data);
    expect(parseUpdate(JSON.stringify({ cursor: null, generation: null, working: false, text: null }))).toEqual({ cursor: null, generation: null, working: false, text: null });
  });

  test("refuses what does not match", () => {
    for (const data of [
      "not json",
      "null",
      "[]",
      JSON.stringify({ cursor: 1, generation: "g", working: true, text: "a", append: "b" }),
      JSON.stringify({ cursor: -1, generation: "g", working: true }),
      JSON.stringify({ cursor: 1.5, generation: "g", working: true }),
      JSON.stringify({ cursor: 1, generation: 4, working: true }),
      JSON.stringify({ cursor: 1, generation: "g" }),
      JSON.stringify({ cursor: 1, generation: "g", working: true, append: 3 }),
      JSON.stringify({ cursor: 1, generation: "g", working: true, entries: [{ id: 1, kind: "message" }] }),
      JSON.stringify({ cursor: 1, generation: "g", working: true, entries: [{ id: "1", kind: "message", role: "robot" }] }),
    ]) expect(parseUpdate(data)).toBeNull();
  });
});
