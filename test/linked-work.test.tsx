import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import { ConversationScreen } from "../src/ui/conversation/screen";
import type { Schedule } from "../src/ui/conversation/use-conversation";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { CONVERSATION_ID, detail, said } from "./fixtures/conversation";
import { mountDom, type MountedDom } from "./fixtures/dom";

const ref = { owner: "graph-node", id: "example/demo#7", url: "https://example.invalid/hidden" } as const;
const permitted = { ref, state: "available", policy: "local", title: "Workshop outline", context: "Book room seven.", url: "https://example.invalid/project/7" } as const;
const denied = { ref: { ...ref, id: "hidden-id" }, state: "unavailable", reason: "unauthorized" } as const;
const linked = { ...detail({ links: [ref] }), sources: [permitted] };
let dom: MountedDom;
let client: MemoryClient;
let poll: () => void;
const schedule: Schedule = (_, run) => { poll = run; return () => {}; };
const openStream = () => () => {};
const panel = () => dom.container.querySelector(".conversation-linked");
const refresh = () => act(async () => { poll(); });

beforeEach(() => {
  dom = mountDom();
  client = createMemoryClient();
  client.seed("conversations.entries", { ok: true, data: { ok: true, entries: [said("m1", "Which room?")] } });
  client.seed("conversations.read", { ok: true, data: linked });
});
afterEach(async () => { await dom.cleanup(); });

async function open(id = CONVERSATION_ID, locale: "en" | "de" = "en") {
  await act(async () => {
    dom.root.render(<I18nProvider value={createI18n(locale)}>
      <ConversationScreen client={client} id={id} schedule={schedule} openStream={openStream} onBack={() => {}} />
    </I18nProvider>);
  });
}

test("shows only authorized text and the checked record URL, including on an archived conversation", async () => {
  const withheld = { ...denied, context: "hidden context", title: "hidden title", url: ref.url };
  client.seed("conversations.read", { ok: true, data: { ...detail({ state: "archived", links: [ref, denied.ref] }), sources: [permitted, withheld] } });
  await open();
  const link = panel()?.querySelector("a");
  expect(link?.textContent).toBe(permitted.title);
  expect(link?.getAttribute("href")).toBe(permitted.url);
  expect(link?.getAttribute("rel")).toContain("noreferrer");
  expect(panel()?.textContent).toContain(permitted.context);
  expect(panel()?.textContent).toContain("Unavailable");
  expect(dom.container.innerHTML).not.toMatch(/hidden-id|hidden context|hidden title|invalid\/hidden|unauthorized/);
  expect(dom.container.querySelector("textarea")?.disabled).toBe(true);
  expect(client.calls.map(call => call.name)).toEqual(["conversations.read", "conversations.entries"]);
});

test("unsafe or absent URLs never fall back to a reference URL, and context remains plain text", async () => {
  const literal = "<img src=x> [open](https://example.invalid)";
  client.seed("conversations.read", { ok: true, data: { ...linked, sources: [{ ...permitted, context: literal, url: "javascript:alert(1)" }] } });
  await open();
  expect(panel()?.textContent).toContain(literal);
  expect(panel()?.querySelector("a,img")).toBeNull();
  client.seed("conversations.read", { ok: true, data: { ...linked, sources: [{ ref, state: "available", policy: "local", title: "Outline" }] } });
  await refresh();
  expect(panel()?.textContent).toContain("Outline");
  expect(panel()?.querySelector("a")).toBeNull();
  expect(panel()?.textContent).not.toContain(literal);
});

test("a same-conversation revocation replaces the source even while updated history is pending", async () => {
  await open(CONVERSATION_ID, "de");
  expect(panel()?.textContent).toContain(permitted.title);
  client.seed("conversations.entries", () => new Promise(() => {}));
  client.seed("conversations.read", { ok: true, data: { ...detail({ links: [denied.ref], activity: { lastAt: "later", status: "idle" } }), sources: [denied] } });
  await refresh();
  expect(panel()?.textContent).toContain("Nicht verfügbar");
  expect(dom.container.innerHTML).not.toContain(permitted.title);
  expect(dom.container.innerHTML).not.toContain(permitted.url);
});

test("failed refresh hides the source without erasing the transcript", async () => {
  await open();
  expect(panel()).not.toBeNull();
  client.seed("conversations.read", { ok: false, status: 403, message: null });
  await refresh();
  expect(panel()).toBeNull();
  expect(dom.container.textContent).toContain("Which room?");
});

test("switching conversations never displays a mismatched detail", async () => {
  await open();
  expect(panel()).not.toBeNull();
  await open("c-2");
  expect(panel()).toBeNull();
  expect(dom.container.innerHTML).not.toContain(permitted.context);
});

test("missing or empty sources never reveal metadata links", async () => {
  client.seedOffContract("conversations.read", { ok: true, data: { ...linked, sources: undefined } });
  await open();
  expect(panel()).toBeNull();
  client.seed("conversations.read", { ok: true, data: { ...linked, sources: [] } });
  await refresh();
  expect(panel()).toBeNull();
  client.seedOffContract("conversations.read", { ok: true, data: { ...linked, sources: [null, { ...permitted, state: "unknown" }] } });
  await refresh();
  expect(panel()?.textContent).toContain("Unavailable");
  expect(panel()?.textContent).not.toContain(permitted.title);
  expect(dom.container.innerHTML).not.toContain(ref.url);
});
