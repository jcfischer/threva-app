import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act } from "react";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import type { OverviewQuery } from "@desk/client";
import type { ConversationMeta, OverviewPage, OverviewRow } from "@desk/types";
import { App } from "../src/ui/app";
import type { Notifier } from "../src/ui/queue/notifier";
import { ConversationsView, SEARCH_MS } from "../src/ui/conversation/list";
import type { Schedule } from "../src/ui/conversation/use-conversation";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { view } from "./fixtures/desk";
import { CONVERSATION_ID, detail, meta, said } from "./fixtures/conversation";
import { mountDom, type MountedDom } from "./fixtures/dom";

let dom: MountedDom;
let client: MemoryClient;

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const row = (extra: Partial<ConversationMeta>, latest: OverviewRow["latest"] = null, match: OverviewRow["match"] = null): OverviewRow => ({
  conversation: meta(extra),
  linked: [],
  latest,
  match,
});

const page = (rows: OverviewRow[], next?: string) => ({ ok: true as const, data: { rows, ...(next ? { next } : {}) } });

function debounce() {
  const jobs: { ms: number; run: () => void; cancelled: boolean }[] = [];
  const schedule: Schedule = (ms, run) => {
    const job = { ms, run, cancelled: false };
    jobs.push(job);
    return () => { job.cancelled = true; };
  };
  const fire = async () => {
    const job = jobs.filter((j) => !j.cancelled).at(-1);
    if (!job) throw new Error("Nothing is scheduled.");
    expect(job.ms).toBe(SEARCH_MS);
    job.cancelled = true;
    await act(async () => { job.run(); await settle(); });
  };
  return { schedule, fire };
}

let timer: ReturnType<typeof debounce>;

beforeEach(() => {
  dom = mountDom();
  client = createMemoryClient();
  timer = debounce();
});
afterEach(async () => {
  await dom.cleanup();
});

const text = () => dom.container.textContent ?? "";
const queries = () => client.calls.filter((c) => c.name === "conversations.overview").map((c) => c.args[0] as OverviewQuery);
const organized = () => client.calls.filter((c) => c.name === "conversations.organize").map((c) => c.args);
const rowsShown = () => Array.from(dom.container.querySelectorAll(".conversations-row")).map((node) => Array.from(node.children).map((part) => part.textContent));
const alert = () => dom.container.querySelector('[role="alert"]')?.textContent;
const button = (label: string) => Array.from(dom.container.querySelectorAll("button")).find((b) => b.textContent === label);
const click = async (label: string) => {
  const target = button(label);
  if (!target) throw new Error(`No button "${label}".`);
  await act(async () => { target.click(); await settle(); });
};

const openRow = async () => {
  const target = dom.container.querySelector<HTMLButtonElement>(".conversations-row");
  if (!target) throw new Error("No row.");
  await act(async () => { target.click(); await settle(); });
};

async function list(active = true) {
  const opened: string[] = [];
  const render = async (isActive: boolean) => {
    await act(async () => {
      dom.root.render(
        <I18nProvider value={createI18n("en")}>
          <ConversationsView client={client} assistantName="Ivy" active={isActive} schedule={timer.schedule} onOpen={(id) => { opened.push(id); }} />
        </I18nProvider>,
      );
      await settle();
    });
  };
  await render(active);
  return { opened, render };
}

type Handlers = Record<string, (e: unknown) => void>;

function typeInto(field: Element, words: string) {
  const key = Object.keys(field).find((k) => k.startsWith("__reactProps$"))!;
  const props = (field as unknown as Record<string, Handlers>)[key];
  return act(async () => { props.onChange({ target: { value: words }, currentTarget: { value: words } }); });
}

const searchBox = () => dom.container.querySelector('input[type="search"]')!;

const search = async (words: string) => {
  await typeInto(searchBox(), words);
  await timer.fire();
};

describe("the Conversations list", () => {
  test("reads the current shelf and lists each row as Cortex sent it", async () => {
    client.seed("conversations.overview", page([
      row({ id: "a", title: "Budget", pinned: true, policy: "cloud", activity: { lastAt: "2026-12-09T10:00:00Z", status: "waiting" } }, { who: "assistant", text: "Two items left." }),
      row({ id: "b", title: "Workshop", activity: { lastAt: "2026-12-01T10:00:00Z", status: "idle" } }, { who: "principal", text: "Is it done?" }),
      row({ id: "c", title: "Empty one", activity: { lastAt: "2026-11-30T10:00:00Z", status: "working" } }),
    ]));
    await list();
    expect(queries()).toEqual([{ state: "current", q: "" }]);
    expect(rowsShown()).toEqual([
      ["Pinned · Budget", "Ivy: Two items left.", "Waiting for you · Dec 9, 2026"],
      ["Workshop", "You: Is it done?", "Ready to continue · Dec 1, 2026 · Local only"],
      ["Empty one", "No messages yet", "Working · Nov 30, 2026 · Local only"],
    ]);
  });

  test("searches 300 ms after the last keystroke and shows Cortex's match line", async () => {
    client.seed("conversations.overview", (query) => page(query.q
      ? [row({ id: "a", title: "Budget" }, { who: "principal", text: "latest" }, { who: "assistant", text: "the hire plan" })]
      : [row({ id: "a", title: "Budget" }, { who: "principal", text: "latest" })]));
    await list();
    await typeInto(searchBox(), "hir");
    expect(queries()).toHaveLength(1);
    await search("hire");
    expect(queries().at(-1)).toEqual({ state: "current", q: "hire" });
    expect(rowsShown()[0]?.[1]).toBe("Ivy: the hire plan");
  });

  test("Show older appends the next page without repeating a row", async () => {
    client.seed("conversations.overview", (query) => (query.cursor === "p2"
      ? page([row({ id: "b", title: "Two" }), row({ id: "c", title: "Three" })])
      : page([row({ id: "a", title: "One" }), row({ id: "b", title: "Two" })], "p2")));
    await list();
    await click("Show older");
    expect(queries().at(-1)).toEqual({ state: "current", q: "", cursor: "p2" });
    expect(rowsShown().map((r) => r[0])).toEqual(["One", "Two", "Three"]);
    expect(button("Show older")).toBeUndefined();
  });

  test("a failed Show older keeps the rows, says so, and Show older asks for the same page again", async () => {
    client.seed("conversations.overview", (query) => (query.cursor
      ? { ok: false, message: "down", status: 503 }
      : page([row({ id: "a", title: "One" })], "p2")));
    await list();
    await click("Show older");
    expect(rowsShown().map((r) => r[0])).toEqual(["One"]);
    expect(alert()).toBe("Older conversations could not be loaded. Press Show older to try again.");
    client.seed("conversations.overview", page([row({ id: "b", title: "Two" })]));
    await click("Show older");
    expect(queries().at(-1)).toEqual({ state: "current", q: "", cursor: "p2" });
    expect(alert()).toBeUndefined();
    expect(rowsShown().map((r) => r[0])).toEqual(["One", "Two"]);
  });

  test("Archived reads the archived shelf", async () => {
    client.seed("conversations.overview", page([]));
    await list();
    await click("Archived");
    expect(queries().at(-1)).toEqual({ state: "archived", q: "" });
    expect(button("Archived")?.getAttribute("aria-pressed")).toBe("true");
  });

  test("opening a row hands its id on", async () => {
    client.seed("conversations.overview", page([row({ id: "a", title: "One" })]));
    const { opened } = await list();
    await openRow();
    expect(opened).toEqual(["a"]);
  });

  test("reads the list again when it becomes active again", async () => {
    client.seed("conversations.overview", page([row({ id: "a", title: "One" })]));
    const { render } = await list();
    await render(false);
    client.seed("conversations.overview", page([row({ id: "a", title: "One", pinned: true })]));
    await render(true);
    expect(queries()).toHaveLength(2);
    expect(rowsShown()[0]?.[0]).toBe("Pinned · One");
  });
});

describe("empty answers", () => {
  test("says there are no current conversations", async () => {
    client.seed("conversations.overview", page([]));
    await list();
    expect(text()).toContain("No current conversations.");
  });

  test("says nothing is archived on Archived", async () => {
    client.seed("conversations.overview", page([]));
    await list();
    await click("Archived");
    expect(text()).toContain("Nothing archived.");
  });

  test("says no conversation matches while searching", async () => {
    client.seed("conversations.overview", page([]));
    await list();
    await search("zebra");
    expect(text()).toContain("No conversation matches.");
  });
});

describe("failures", () => {
  test("a failed first read says it is not an empty history, with Cortex's text, and Retry reads again", async () => {
    client.seed("conversations.overview", { ok: false, message: "The conversation store is closed.", status: 503 });
    await list();
    expect(alert()).toBe("Conversations could not be loaded: The conversation store is closed. This is not an empty history.Retry");
    expect(text()).not.toContain("No current conversations.");
    client.seed("conversations.overview", page([row({ id: "a", title: "One" })]));
    await click("Retry");
    expect(alert()).toBeUndefined();
    expect(rowsShown().map((r) => r[0])).toEqual(["One"]);
  });

  test("without a Cortex text it says Cortex did not answer", async () => {
    client.seed("conversations.overview", { ok: false, message: null, status: 0 });
    await list();
    expect(alert()).toBe("Conversations could not be loaded: Cortex did not answer. This is not an empty history.Retry");
  });

  test("a failed refresh keeps the rows and says the list could not be refreshed", async () => {
    client.seed("conversations.overview", page([row({ id: "a", title: "One" })]));
    const { render } = await list();
    client.seed("conversations.overview", { ok: false, message: "down", status: 503 });
    await render(false);
    await render(true);
    expect(rowsShown().map((r) => r[0])).toEqual(["One"]);
    expect(alert()).toBe("The list could not be refreshed.Retry");
  });
});

const QUIET: Notifier = {
  permission: () => "unavailable",
  requestPermission: () => Promise.resolve("unavailable"),
  hidden: () => false,
  notify: () => { return; },
  focus: () => { return; },
};

async function app() {
  client.seed("desk", { ok: true, data: view() });
  client.seed("conversations.read", { ok: true, data: detail() });
  client.seed("conversations.entries", { ok: true, data: { ok: true, entries: [said("e1", "Is the workshop done?")] } });
  await act(async () => {
    dom.root.render(<I18nProvider value={createI18n("en")}><App client={client} notifier={QUIET} /></I18nProvider>);
    await settle();
  });
  const viewButton = Array.from(dom.container.querySelectorAll('[role="group"] button')).find((b) => b.textContent === "Conversations") as HTMLButtonElement;
  await act(async () => { viewButton.click(); await settle(); });
  return viewButton;
}

describe("in Threva", () => {
  test("Conversations is a view; Back from an opened row returns with the same shelf and search", async () => {
    client.seed("conversations.overview", page([row({ id: CONVERSATION_ID, title: "Is the workshop done?", state: "archived" })]));
    const viewButton = await app();
    expect(viewButton.getAttribute("aria-pressed")).toBe("true");
    expect(queries()).toEqual([{ state: "current", q: "" }]);
    await click("Archived");
    await typeInto(searchBox(), "workshop");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, SEARCH_MS + 50)); });
    expect(queries().at(-1)).toEqual({ state: "archived", q: "workshop" });
    await openRow();
    expect(dom.container.querySelector(".wrap-body")?.hasAttribute("hidden")).toBe(true);
    expect(dom.container.querySelector(".conversation h2")?.textContent).toBe("Is the workshop done?");
    await click("Back");
    expect(dom.container.querySelector(".wrap-body")?.hasAttribute("hidden")).toBe(false);
    expect(button("Archived")?.getAttribute("aria-pressed")).toBe("true");
    expect(dom.container.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe("workshop");
    expect(queries().at(-1)).toEqual({ state: "archived", q: "workshop" });
  });

  test("Pin and Archive send the change, show Cortex's state, and the list reflects it after Back", async () => {
    let stored = meta();
    client.seed("conversations.overview", () => page([row({ ...stored })]));
    client.seed("conversations.organize", (_id, change) => {
      stored = { ...stored, ...change };
      return { ok: true, data: { ok: true, conversation: stored } };
    });
    await app();
    client.seed("conversations.read", () => ({ ok: true, data: detail(stored) }));
    await openRow();
    await click("Pin");
    expect(organized().at(-1)).toEqual([CONVERSATION_ID, { pinned: true }]);
    expect(button("Unpin")?.getAttribute("aria-pressed")).toBe("true");
    await click("Archive");
    expect(organized().at(-1)).toEqual([CONVERSATION_ID, { state: "archived" }]);
    expect(button("Restore")).toBeDefined();
    expect(text()).toContain("Archived. Restore it to continue.");
    await click("Back");
    expect(rowsShown()[0]?.[0]).toBe("Pinned · Is the workshop done?");
    expect(queries()).toHaveLength(2);
    await openRow();
    await click("Restore");
    expect(organized().at(-1)).toEqual([CONVERSATION_ID, { state: "current" }]);
    expect(button("Archive")).toBeDefined();
  });

  test("a failed change leaves the button as it was and says it was not confirmed", async () => {
    client.seed("conversations.overview", page([row({})]));
    client.seed("conversations.organize", { ok: false, message: null, status: 0 });
    await app();
    await openRow();
    await click("Pin");
    expect(button("Pin")?.getAttribute("aria-pressed")).toBe("false");
    expect(alert()).toBe("Not confirmed. Try again; repeating it changes nothing twice.");
    await click("Archive");
    expect(button("Archive")).toBeDefined();
    expect(button("Restore")).toBeUndefined();
  });
});


describe("markdown in the Conversations list", () => {
  const lineOf = async (text: string, match: OverviewRow["match"] = null) => {
    client.seed("conversations.overview", (query) => page([row({ id: "a", title: "Budget" }, { who: "assistant", text }, query.q ? match : null)]));
    await list();
    return () => dom.container.querySelector(".conversations-line")!;
  };

  test("bold, code and italics render as elements and their marks are gone", async () => {
    const line = (await lineOf("**Plan** for `today` and _more_"))();
    expect(line.textContent).toBe("Ivy: Plan for today and more");
    expect(line.querySelector("strong")?.textContent).toBe("Plan");
    expect(line.querySelector("code")?.textContent).toBe("today");
    expect(line.querySelector("em")?.textContent).toBe("more");
    expect(line.textContent).not.toMatch(/[*_`]/);
  });

  test("a link shows its label as text, with no anchor inside the row's button", async () => {
    const line = (await lineOf("Read [the docs](https://example.com) first."))();
    expect(line.textContent).toBe("Ivy: Read the docs first.");
    expect(dom.container.querySelector(".conversations-row a")).toBeNull();
    expect(line.innerHTML).not.toContain("example.com");
  });

  test("headings, list markers and paragraphs collapse onto one line in the same row", async () => {
    const line = (await lineOf("# Summary\n\n- one\n- **two**\n\nLast paragraph."))();
    expect(line.textContent).toBe("Ivy: Summary one two Last paragraph.");
    expect(line.querySelectorAll("br, p, ul, li, h4, h5, h6, div")).toHaveLength(0);
    expect(line.querySelector("strong")?.textContent).toBe("two");
    expect(rowsShown()[0]).toHaveLength(3);
  });

  test("a search match line renders the same way", async () => {
    await lineOf("latest", { who: "principal", text: "the **hire** plan" });
    await search("hire");
    const line = dom.container.querySelector(".conversations-line")!;
    expect(line.textContent).toBe("You: the hire plan");
    expect(line.querySelector("strong")?.textContent).toBe("hire");
  });

  test("HTML and unbalanced marks show as written and inject nothing", async () => {
    const line = (await lineOf("<script>alert(1)</script> and **open"))();
    expect(line.textContent).toBe("Ivy: <script>alert(1)</script> and **open");
    expect(dom.container.querySelector("script")).toBeNull();
    expect(line.querySelector("strong")).toBeNull();
  });
});
