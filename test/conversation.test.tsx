import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act } from "react";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import type { ConversationEntry } from "@desk/types";
import { App } from "../src/ui/app";
import type { Notifier } from "../src/ui/queue/notifier";
import { ConversationScreen } from "../src/ui/conversation/screen";
import { BUSY_MS, IDLE_MS, MAX_PAGES, type Schedule } from "../src/ui/conversation/use-conversation";
import type { OpenStream, StreamHandlers } from "../src/ui/conversation/stream";
import { conversationStreamPath } from "@desk/client";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { view } from "./fixtures/desk";
import { answered, CONVERSATION_ID, detail, meta, said } from "./fixtures/conversation";
import { mountDom, type MountedDom } from "./fixtures/dom";

const DASHED = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

let dom: MountedDom;
let client: MemoryClient;

interface Job { ms: number; run: () => void; cancelled: boolean }

function manualClock() {
  const jobs: Job[] = [];
  const schedule: Schedule = (ms, run) => {
    const job = { ms, run, cancelled: false };
    jobs.push(job);
    return () => { job.cancelled = true; };
  };
  const waiting = () => jobs.filter((job) => !job.cancelled);
  const fire = async () => {
    const job = waiting().at(-1);
    if (!job) throw new Error("Nothing is scheduled.");
    job.cancelled = true;
    await act(async () => {
      job.run();
      await settle();
    });
  };
  return { jobs, schedule, waiting, fire };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

let clock: ReturnType<typeof manualClock>;

function fakeStream() {
  const opened: { path: string; handlers: StreamHandlers; closed: boolean }[] = [];
  const open: OpenStream = (path, handlers) => {
    const stream = { path, handlers, closed: false };
    opened.push(stream);
    return () => { stream.closed = true; };
  };
  const current = () => {
    const stream = opened.at(-1);
    if (!stream || stream.closed) throw new Error("No stream is open.");
    return stream;
  };
  const send = async (data: unknown) => {
    await act(async () => {
      current().handlers.update(typeof data === "string" ? data : JSON.stringify(data));
      await settle();
    });
  };
  const lose = async () => {
    await act(async () => {
      current().handlers.lost();
      await settle();
    });
  };
  return { opened, open, send, lose };
}

let stream: ReturnType<typeof fakeStream>;

beforeEach(() => {
  dom = mountDom();
  client = createMemoryClient();
  clock = manualClock();
  stream = fakeStream();
});
afterEach(async () => {
  await dom.cleanup();
});

async function open(assistantName: string | null = "Ivy") {
  let left = 0;
  await act(async () => {
    dom.root.render(
      <I18nProvider value={createI18n("en")}>
        <ConversationScreen client={client} id={CONVERSATION_ID} assistantName={assistantName} schedule={clock.schedule} openStream={stream.open} onBack={() => { left += 1; }} />
      </I18nProvider>,
    );
    await settle();
  });
  return { left: () => left };
}

const text = () => dom.container.textContent ?? "";
const names = () => client.calls.map((call) => call.name);
const button = (label: string) => Array.from(dom.container.querySelectorAll("button")).find((b) => b.textContent === label);
const click = async (label: string) => {
  const target = button(label);
  if (!target) throw new Error(`No button "${label}".`);
  await act(async () => {
    target.click();
    await settle();
  });
};
const box = () => dom.container.querySelector("textarea")!;
const alert = () => dom.container.querySelector('[role="alert"]')?.textContent;
const sends = () => client.calls.filter((call) => call.name === "conversations.send");
const messages = () => Array.from(dom.container.querySelectorAll(".conversation-msg")).map((node) => node.textContent);

function seedEntries(entries: ConversationEntry[]) {
  client.seed("conversations.entries", { ok: true, data: { ok: true, entries } });
}

type Handlers = Record<string, (e: unknown) => void>;

function reactProps(field: Element): Handlers {
  const key = Object.keys(field).find((k) => k.startsWith("__reactProps$"))!;
  return (field as unknown as Record<string, Handlers>)[key];
}

const typeInto = (field: Element, words: string) =>
  act(async () => {
    reactProps(field).onChange({ target: { value: words }, currentTarget: { value: words } });
  });

const pressEnter = async (field: Element, shiftKey = false) => {
  await act(async () => {
    reactProps(field).onKeyDown({ key: "Enter", shiftKey, preventDefault() { return; } });
    await settle();
  });
};

const typeAndSend = async (words: string) => {
  await typeInto(box(), words);
  await click("Send");
};

describe("reading a conversation", () => {
  test("shows the title, the status and every user and assistant message in entry order", async () => {
    client.seed("conversations.read", { ok: true, data: detail({ activity: { lastAt: "x", status: "waiting" } }) });
    seedEntries([
      said("e1", "Is the workshop done?"),
      { id: "t1", kind: "cortex.tool-activity", role: "tool", text: "read a file" },
      answered("e2", "Almost. **Two** items are left."),
      said("e3", "Which ones?"),
    ]);
    await open();
    expect(dom.container.querySelector("h2")?.textContent).toBe("Is the workshop done?");
    expect(text()).toContain("Waiting for you");
    expect(messages()).toEqual(["YouIs the workshop done?", "IvyAlmost. Two items are left.", "YouWhich ones?"]);
    expect(dom.container.querySelector(".conversation-msg.assistant strong")?.textContent).toBe("Two");
    expect(text()).not.toContain("read a file");
  });

  test("names each status Cortex sends", async () => {
    for (const [status, line] of [["working", "Working"], ["waiting", "Waiting for you"], ["idle", "Ready to continue"]] as const) {
      client.seed("conversations.read", { ok: true, data: detail({ activity: { lastAt: "x", status } }) });
      seedEntries([]);
      await open();
      expect(dom.container.querySelector("[data-conversation-status]")?.textContent).toBe(line);
      await act(async () => { dom.root.render(<div />); });
    }
  });

  test("follows next until no cursor comes back and shows every entry once", async () => {
    client.seed("conversations.read", { ok: true, data: detail() });
    client.seed("conversations.entries", (_id, cursor) => {
      const page = cursor === undefined ? 0 : Number(cursor);
      return { ok: true, data: { ok: true, entries: [said(`u${page}`, `question ${page}`), answered(`a${page}`, `answer ${page}`)], ...(page < 2 ? { next: String(page + 1) } : {}) } };
    });
    await open();
    expect(client.calls.filter((call) => call.name === "conversations.entries").map((call) => call.args[1])).toEqual([undefined, "1", "2"]);
    expect(messages()).toEqual(["Youquestion 0", "Ivyanswer 0", "Youquestion 1", "Ivyanswer 1", "Youquestion 2", "Ivyanswer 2"]);
  });

  test("stops after 25 pages even when Cortex keeps sending a cursor", async () => {
    client.seed("conversations.read", { ok: true, data: detail() });
    let page = 0;
    client.seed("conversations.entries", () => {
      page += 1;
      return { ok: true, data: { ok: true, entries: [said(`u${page}`, `q${page}`)], next: String(page) } };
    });
    await open();
    expect(client.calls.filter((call) => call.name === "conversations.entries")).toHaveLength(MAX_PAGES);
    expect(messages()).toHaveLength(MAX_PAGES);
    expect(names()).not.toContain("conversations.targets");
  });

  test("a conversation Cortex refuses with 503 shows Cortex's text, offers Back and sends nothing", async () => {
    client.seed("conversations.read", { ok: false, status: 503, message: "Conversations are not set up on this stack." });
    const screen = await open();
    expect(alert()).toBe("Conversations are not set up on this stack.");
    expect(names()).toEqual(["conversations.read"]);
    expect(clock.waiting()).toHaveLength(0);
    expect(dom.container.querySelector("textarea")).toBeNull();
    await click("Back");
    expect(screen.left()).toBe(1);
  });
});

describe("re-reading while open", () => {
  test("leaving while areas load prevents the disabled surface from starting a Desk read", async () => {
    client.seed("conversations.read", { ok: true, data: detail() });
    seedEntries([said("entry", "Question")]);
    client.seed("conversations.capabilities", { ok: true, data: { types: [{ type: "balance-task", status: "ready", egress: "local" }] } });
    client.seed("conversations.proposals", { ok: true, data: { proposals: [] } });
    const pending = Promise.withResolvers<{ enabled: false }>();
    client.seed("conversations.areas", async () => {
      return { ok: true, data: await pending.promise };
    });
    await open();
    await click("Balance task");
    expect(names()).toContain("conversations.areas");
    await act(async () => { dom.root.render(<div />); });
    pending.resolve({ enabled: false });
    await settle();
    expect(names()).not.toContain("desk");
  });

  test("a lost draft reply keeps its request ID through a temporary read failure", async () => {
    client.seed("conversations.read", { ok: true, data: detail() });
    seedEntries([said("entry", "Question")]);
    const target = { connectionId: "south", capabilityId: "balance.task.create", label: "South" };
    client.seed("conversations.targets", { ok: true, data: { targets: [target] } });
    client.seed("conversations.make", { ok: false, status: 0, message: "Lost draft response" });
    const submit = async () => {
      const picker = dom.container.querySelector("select")!;
      await act(async () => {
        picker.selectedIndex = 1;
        picker.dispatchEvent(new window.Event("change", { bubbles: true }));
      });
      await click("Make");
    };
    await open();
    await submit();
    const writes = () => client.calls.filter(call => call.name === "conversations.make");
    const first = writes()[0];
    expect(first.args[3]).toMatch(DASHED);
    client.seed("conversations.read", { ok: false, status: 0, message: "Offline" });
    await clock.fire();
    expect(button("Make")).toBeUndefined();
    client.seed("conversations.read", { ok: true, data: detail() });
    await clock.fire();
    expect(writes()).toHaveLength(1);
    await submit();
    expect(writes()).toEqual([first, first]);
  });

  test("a lost task reply and temporary read failure preserve the original submission and recover its receipt", async () => {
    const capability = { type: "balance-task", status: "ready", egress: "local" };
    client.seed("conversations.read", { ok: true, data: detail({ title: "Original title" }) });
    seedEntries([said("entry", "Question")]);
    client.seed("conversations.capabilities", { ok: true, data: { types: [capability] } });
    client.seed("conversations.proposals", { ok: true, data: { proposals: [] } });
    client.seed("conversations.areas", { ok: true, data: { enabled: true, areas: [{ ref: "office", label: "Office" }] } });
    client.seed("conversations.propose", { ok: false, status: 0, message: "Lost reply" });
    await open();
    await click("Balance task");
    const area = dom.container.querySelector("select")!;
    await act(async () => {
      area.value = "office";
      area.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    await click("Submit task");
    const submissions = () => client.calls.filter(call => call.name === "conversations.propose");
    const first = submissions()[0];
    expect(first.args[3]).toMatch(DASHED);
    const recover = async () => {
      client.seed("conversations.read", { ok: false, status: 0, message: "Offline" });
      await clock.fire();
      expect(button("Balance task")).toBeUndefined();
      expect(dom.container.querySelector("input")).toBeNull();
      client.seed("conversations.read", { ok: true, data: detail({ title: "Changed title", activity: { status: "waiting", lastAt: "later" } }) });
      await clock.fire();
    };
    await recover();
    expect(dom.container.querySelector("input")?.value).toBe("Original title");
    expect(dom.container.querySelector("select")?.value).toBe("office");
    await click("Submit task");
    expect(submissions()).toEqual([first, first]);
    client.seed("conversations.proposals", { ok: true, data: { proposals: [{
      proposal: { conversationId: CONVERSATION_ID, entryId: "entry", type: "balance-task", revision: 1, proposalId: String(first.args[3]), fields: { title: "Original title", area: "office" } },
      sentence: "Original title in Office", feedback: "created", refusal: null, digest: "a".repeat(64), missing: [], capability,
    }] } });
    await recover();
    expect(text()).toContain("Task created.");
    expect(button("Submit task")).toBeUndefined();
    expect(submissions()).toHaveLength(2);
  });

  test("refuses exchange actions after an incomplete history refresh until the new entries arrive", async () => {
    client.seed("conversations.read", { ok: true, data: detail() });
    seedEntries([said("first", "Earlier question")]);
    client.seed("conversations.targets", { ok: true, data: { targets: [{ capabilityId: "balance.task.create", connectionId: "south", label: "South" }] } });
    await open();
    expect(button("Make")).toBeDefined();
    client.seed("conversations.read", { ok: true, data: detail({ activity: { lastAt: "later", status: "waiting" } }) });
    client.seed("conversations.entries", { ok: false, status: 403, message: "Denied" });
    await clock.fire();
    expect(button("Make")).toBeUndefined();
    seedEntries([said("second", "New question")]);
    await clock.fire();
    expect(button("Make")).toBeDefined();
  });

  test("re-reads every 2 s while the assistant works and every 15 s when idle, entries only after a change", async () => {
    client.seed("conversations.read", { ok: true, data: detail({ activity: { lastAt: "1", status: "working" } }) });
    seedEntries([said("e1", "Is the workshop done?")]);
    await open();
    expect(clock.waiting().map((job) => job.ms)).toEqual([BUSY_MS]);
    await clock.fire();
    expect(names()).toEqual(["conversations.read", "conversations.entries", "conversations.read"]);
    expect(clock.waiting().map((job) => job.ms)).toEqual([BUSY_MS]);
    client.seed("conversations.read", { ok: true, data: detail({ activity: { lastAt: "2", status: "idle" } }) });
    seedEntries([said("e1", "Is the workshop done?"), answered("e2", "Yes, it is.")]);
    await clock.fire();
    expect(names().slice(3, 5)).toEqual(["conversations.read", "conversations.entries"]);
    expect(names().slice(5).sort()).toEqual(["conversations.capabilities", "conversations.proposals", "conversations.targets"]);
    expect(text()).toContain("Yes, it is.");
    expect(clock.waiting().map((job) => job.ms)).toEqual([IDLE_MS]);
  });

  test("stops reading when the user leaves", async () => {
    client.seed("conversations.read", { ok: true, data: detail() });
    seedEntries([]);
    await open();
    expect(clock.waiting()).toHaveLength(1);
    await act(async () => { dom.root.render(<div />); });
    expect(clock.waiting()).toHaveLength(0);
  });
});

describe("sending", () => {
  test("Send empties the box, shows the message as You and the submission's status", async () => {
    client.seed("conversations.read", { ok: true, data: detail() });
    seedEntries([said("e1", "Is the workshop done?"), answered("e2", "Almost.")]);
    client.seed("conversations.send", (_id, words, inputId) => ({ ok: true, data: { ok: true, duplicate: false, submission: { inputId, submission: "s1", status: "queued" } } }));
    await open();
    client.seed("conversations.read", () => ({ ok: true, data: detail({ activity: { lastAt: "2", status: "working" } }, [
      { inputId: "earlier", submission: "s0", status: "placed" },
      ...sends().map((call) => ({ inputId: String(call.args[2]), submission: "s1", status: "queued" as const })),
    ]) }));
    await typeAndSend("Thanks, one more question");
    expect(sends()[0]?.args.slice(0, 2)).toEqual([CONVERSATION_ID, "Thanks, one more question"]);
    expect(sends()[0]?.args[2]).toMatch(DASHED);
    expect(box().value).toBe("");
    expect(messages().at(-1)).toBe("YouThanks, one more question");
    expect(text()).toContain("Queued, waits for the current turn");
  });

  test("the pending line follows Cortex's status and leaves once the message is in the record", async () => {
    client.seed("conversations.read", { ok: true, data: detail() });
    seedEntries([]);
    client.seed("conversations.send", (_id, _words, inputId) => ({ ok: true, data: { ok: true, duplicate: false, submission: { inputId, submission: "s1", status: "queued" } } }));
    await open();
    await typeAndSend("Which ones?");
    const inputId = String(sends()[0]?.args[2]);
    client.seed("conversations.read", { ok: true, data: detail({ activity: { lastAt: "2", status: "working" } }, [{ inputId, submission: "s1", status: "placed" }]) });
    seedEntries([said("e1", "Which ones?")]);
    await clock.fire();
    expect(text()).toContain("Working on this");
    expect(messages()).toEqual(["YouWhich ones?"]);
    client.seed("conversations.read", { ok: true, data: detail({ activity: { lastAt: "3", status: "idle" } }) });
    seedEntries([said("e1", "Which ones?"), answered("e2", "The poster and the survey.")]);
    await clock.fire();
    expect(text()).not.toContain("Working on this");
    expect(messages()).toEqual(["YouWhich ones?", "IvyThe poster and the survey."]);
  });

  test("Enter sends and Shift+Enter does not", async () => {
    client.seed("conversations.read", { ok: true, data: detail() });
    seedEntries([]);
    client.seed("conversations.send", (_id, _words, inputId) => ({ ok: true, data: { ok: true, duplicate: false, submission: { inputId, submission: "s1", status: "queued" } } }));
    await open();
    await typeInto(box(), "First line");
    await pressEnter(box(), true);
    expect(sends()).toHaveLength(0);
    await pressEnter(box());
    expect(sends()).toHaveLength(1);
  });

  test("a send Cortex did not confirm keeps the text and resends it with the same input id", async () => {
    client.seed("conversations.read", { ok: true, data: detail() });
    seedEntries([]);
    let attempt = 0;
    client.seed("conversations.send", (_id, _words, inputId) => {
      attempt += 1;
      if (attempt === 1) return { ok: false, message: null, status: 0 };
      if (attempt === 2) return { ok: false, message: "The conversation store is busy.", status: 503 };
      return { ok: true, data: { ok: true, duplicate: true, submission: { inputId, submission: "s1", status: "queued" } } };
    });
    await open();
    await typeAndSend("Thanks, one more question");
    expect(alert()).toBe("Cortex did not confirm your message. It is still here. Send again to retry the same message.");
    expect(box().value).toBe("Thanks, one more question");
    await click("Send");
    expect(alert()).toBe("The conversation store is busy.");
    expect(box().value).toBe("Thanks, one more question");
    await click("Send");
    expect(box().value).toBe("");
    expect(alert()).toBeUndefined();
    const ids = sends().map((call) => call.args[2]);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(1);
    expect(sends().map((call) => call.args[1])).toEqual(["Thanks, one more question", "Thanks, one more question", "Thanks, one more question"]);
  });
});

describe("a failed answer", () => {
  test("reads No answer with Cortex's error and Retry on the last one resends the last message with a new id", async () => {
    client.seed("conversations.read", { ok: true, data: detail() });
    seedEntries([
      said("e1", "First question"),
      { id: "e2", kind: "message", role: "assistant", error: "The model timed out." },
      said("e3", "Second question"),
      { id: "e4", kind: "message", role: "assistant", error: "The model is offline." },
    ]);
    client.seed("conversations.send", (_id, _words, inputId) => ({ ok: true, data: { ok: true, duplicate: false, submission: { inputId, submission: "s1", status: "queued" } } }));
    await open();
    expect(text()).toContain("No answer: The model timed out.");
    expect(text()).toContain("No answer: The model is offline.");
    const retries = Array.from(dom.container.querySelectorAll("button")).filter((b) => b.textContent === "Retry");
    expect(retries).toHaveLength(1);
    expect(retries[0]?.closest(".conversation-msg")?.textContent).toContain("The model is offline.");
    await typeAndSend("Second question");
    await click("Retry");
    expect(sends()).toHaveLength(2);
    expect(sends()[1]?.args[1]).toBe("Second question");
    expect(sends()[1]?.args[2]).toMatch(DASHED);
    expect(sends()[1]?.args[2]).not.toBe(sends()[0]?.args[2]);
  });
});

describe("retry and late refusals", () => {
  test("Retry is offered only when the failure is the newest line, and resends the message that failed", async () => {
    client.seed("conversations.read", { ok: true, data: detail() });
    seedEntries([
      said("e1", "First question"),
      { id: "e2", kind: "message", role: "assistant", error: "The model timed out." },
      said("e3", "Second question"),
      answered("e4", "Here it is."),
    ]);
    await open();
    expect(text()).toContain("No answer: The model timed out.");
    expect(button("Retry")).toBeUndefined();
  });

  test("a refusal after the first read shows Cortex's text and stops reading", async () => {
    client.seed("conversations.read", { ok: true, data: detail({ activity: { lastAt: "1", status: "working" } }) });
    seedEntries([said("e1", "Is the workshop done?")]);
    await open();
    client.seed("conversations.read", { ok: false, status: 503, message: "Conversations are not set up on this stack." });
    await clock.fire();
    expect(alert()).toBe("Conversations are not set up on this stack.");
    expect(messages()).toEqual(["YouIs the workshop done?"]);
    expect(clock.waiting()).toHaveLength(0);
  });
});

describe("an archived conversation", () => {
  test("disables the box and Send and says to restore it", async () => {
    client.seed("conversations.read", { ok: true, data: detail({ state: "archived" }) });
    seedEntries([said("e1", "Old question")]);
    await open();
    expect(text()).toContain("Archived. Restore it to continue.");
    expect(box().disabled).toBe(true);
    expect(button("Send")?.disabled).toBe(true);
  });
});

test("without an assistant name the answers are labelled Assistant", async () => {
  client.seed("conversations.read", { ok: true, data: detail() });
  seedEntries([answered("e1", "Hello.")]);
  await open(null);
  expect(messages()).toEqual(["AssistantHello."]);
});

const QUIET: Notifier = {
  permission: () => "unavailable",
  requestPermission: () => Promise.resolve("unavailable"),
  hidden: () => false,
  notify: () => { return; },
  focus: () => { return; },
};

describe("leaving", () => {
  for (const name of ["Day", "Week", "Everything"] as const) {
    test(`Back returns to ${name}, where the user asked from`, async () => {
      client.seed("desk", { ok: true, data: view() });
      client.seed("conversations.ask", { ok: true, data: { ok: true, conversation: meta() } });
      client.seed("conversations.read", { ok: true, data: detail() });
      seedEntries([said("e1", "Is the workshop done?")]);
      await act(async () => {
        dom.root.render(<I18nProvider value={createI18n("en")}><App client={client} notifier={QUIET} /></I18nProvider>);
        await settle();
      });
      const viewButton = () => Array.from(dom.container.querySelectorAll('[role="group"] button')).find((b) => b.textContent === name)!;
      await act(async () => { (viewButton() as HTMLButtonElement).click(); await settle(); });
      const input = dom.container.querySelector('input[type="text"]')!;
      await typeInto(input, "is the workshop done?");
      await pressEnter(input);
      await click("Open the conversation");
      const body = dom.container.querySelector(".wrap-body")!;
      expect(body.hasAttribute("hidden")).toBe(true);
      expect(dom.container.querySelector(".conversation h2")?.textContent).toBe("Is the workshop done?");
      await click("Back");
      expect(body.hasAttribute("hidden")).toBe(false);
      expect(dom.container.querySelector(".conversation")).toBeNull();
      expect(viewButton().getAttribute("aria-pressed")).toBe("true");
    });
  }
});

describe("watching the answer as it is written", () => {
  const live = () => dom.container.querySelector(".conversation-msg.live");
  const working = () => dom.container.querySelector(".conversation-working");

  async function asked() {
    client.seed("conversations.read", { ok: true, data: detail({ activity: { lastAt: "1", status: "working" } }) });
    seedEntries([said("1", "Explain server-sent events")]);
    await open();
  }

  test("opens the conversation's stream on mount and closes it when the user leaves", async () => {
    await asked();
    expect(stream.opened.map((s) => s.path)).toEqual([conversationStreamPath(CONVERSATION_ID)]);
    expect(stream.opened[0]?.closed).toBe(false);
    await act(async () => { dom.root.render(<div />); });
    expect(stream.opened[0]?.closed).toBe(true);
  });

  test("shows the working line until text arrives, then one growing answer rendered as markdown", async () => {
    await asked();
    await stream.send({ cursor: 1, generation: "g1", working: true, entries: [said("1", "Explain server-sent events")] });
    expect(working()?.textContent).toBe("Ivy is working");
    expect(working()?.getAttribute("role")).toBe("status");
    expect(live()).toBeNull();
    await stream.send({ cursor: 1, generation: "g1", working: true, text: "" });
    expect(working()?.textContent).toBe("Ivy is working");
    expect(live()).toBeNull();
    await stream.send({ cursor: 1, generation: "g1", working: true, append: "They are **one-way**" });
    await stream.send({ cursor: 1, generation: "g1", working: true, append: " pushes over HTTP." });
    expect(working()).toBeNull();
    expect(dom.container.querySelectorAll(".conversation-msg.live")).toHaveLength(1);
    expect(live()?.getAttribute("aria-label")).toBe("Ivy, answering…");
    expect(live()?.textContent).toBe("Ivy, answering…They are one-way pushes over HTTP.");
    expect(live()?.querySelector("strong")?.textContent).toBe("one-way");
    await stream.send({ cursor: 1, generation: "g2", working: true, append: "A new turn" });
    expect(live()?.textContent).toBe("Ivy, answering…A new turn");
  });

  test("the saved answer replaces the live one and no text shows twice", async () => {
    await asked();
    await stream.send({ cursor: 1, generation: "g1", working: true, text: "They are one-way" });
    await stream.send({ cursor: 2, generation: "g1", working: false, entries: [answered("2", "They are one-way pushes.")] });
    expect(live()).toBeNull();
    expect(messages()).toEqual(["YouExplain server-sent events", "IvyThey are one-way pushes."]);
    await stream.send({ cursor: 2, generation: "g1", working: false, append: " pushes." });
    expect(live()).toBeNull();
    expect(text().split("They are one-way").length - 1).toBe(1);
  });

  test("a lost stream falls back to polling, and the next poll's saved answer replaces the live text", async () => {
    await asked();
    await stream.send({ cursor: 1, generation: "g1", working: true, text: "They are one-way" });
    const reads = names().filter((name) => name === "conversations.read").length;
    seedEntries([said("1", "Explain server-sent events"), answered("2", "They are one-way pushes.")]);
    client.seed("conversations.read", { ok: true, data: detail({ activity: { lastAt: "2", status: "idle" } }) });
    await stream.lose();
    expect(names().filter((name) => name === "conversations.read").length).toBe(reads + 1);
    expect(live()).toBeNull();
    expect(messages()).toEqual(["YouExplain server-sent events", "IvyThey are one-way pushes."]);
    expect(clock.waiting().map((job) => job.ms)).toEqual([IDLE_MS]);
  });

  test("an update that does not match is ignored and the last good state stays", async () => {
    await asked();
    await stream.send({ cursor: 1, generation: "g1", working: true, text: "They are one-way" });
    await stream.send("not json");
    await stream.send({ cursor: 1, generation: "g1", working: true, text: "Gone", append: "Also gone" });
    await stream.send({ cursor: "1", generation: "g1", working: true, text: "Gone" });
    expect(live()?.textContent).toBe("Ivy, answering…They are one-way");
  });

  test("polling goes on while the stream is open", async () => {
    await asked();
    await stream.send({ cursor: 1, generation: "g1", working: true, text: "They are" });
    expect(clock.waiting().map((job) => job.ms)).toEqual([BUSY_MS]);
    await clock.fire();
    expect(names().filter((name) => name === "conversations.read")).toHaveLength(2);
    expect(live()?.textContent).toBe("Ivy, answering…They are");
  });
});
