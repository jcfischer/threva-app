import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act, type ReactNode } from "react";
import type { Result } from "@desk/client";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import type { DeskAction, DeskItem } from "@desk/types";
import { QueueContext } from "../src/ui/cards/act";
import { HandoffCard } from "../src/ui/cards/handoff-card";
import { MailCard } from "../src/ui/cards/mail-cards";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { item, NOW } from "./fixtures/desk";
import { inputText, mountDom, type MountedDom } from "./fixtures/dom";

const action = (id: string, wired = true): DeskAction => ({ id, role: "secondary", wired });
const handTo = (name = "Ivy"): DeskAction => ({ ...action("mail.assistant"), labelPhrase: { code: "mail.assistant", params: { name } } });

const mail = (actions: DeskAction[], overrides: Partial<DeskItem> = {}): DeskItem =>
  item({ key: "mail:1", kind: "mail", title: "Budget for next year", actions, detail: { summary: "", links: [] }, ...overrides });

const ready = (overrides: Partial<DeskItem> = {}): DeskItem =>
  item({
    key: "assistant:h1",
    kind: "mail-handoff",
    title: "Ivy drafted a reply to Ada: “Budget for next year”",
    why: "Approve saves it in your Work Drafts; nothing is sent.",
    actions: [{ id: "assistant.approve", role: "primary", wired: true }, action("assistant.edit"), action("assistant.discard")],
    handoff: { id: "h1", state: "ready", line: "Ready.", since: NOW, findings: ["The draft is in the shared folder.", "Ada needs it by Friday."], draft: "Hi Ada,\nI will look at it tomorrow." },
    ...overrides,
  });

const failedHandoff = (): DeskItem =>
  item({
    key: "assistant:h2",
    kind: "mail-handoff",
    title: "Ivy could not finish “Budget for next year” from Ada",
    why: "The model lane timed out.",
    actions: [{ ...action("assistant.retry"), role: "primary", labelPhrase: { code: "assistant.retry", params: { name: "Ivy" } } }, action("assistant.discard")],
    handoff: { id: "h2", state: "failed", line: "Ivy could not finish: The model lane timed out.", since: NOW },
  });

let dom: MountedDom;
let client: MemoryClient;
let refreshed = 0;
const refused = (message: string, status: number): Result<never> => ({ ok: false, message, status });
const sends = () => client.calls.filter((c) => c.name === "mail.send").map((c) => c.args[0]);
const hands = () => client.calls.filter((c) => c.name === "mail.hand").map((c) => c.args);

beforeEach(() => {
  dom = mountDom();
  client = createMemoryClient();
  refreshed = 0;
  client.seed("mail.send", { ok: true, data: { ok: true } });
  client.seed("mail.hand", { ok: true, data: { message: "Handed to Ivy. The result comes back here as a card." } });
});
afterEach(async () => {
  await dom.cleanup();
});

async function mount(node: ReactNode, { locale = "en", unnamed = false }: { locale?: "en" | "de"; unnamed?: boolean } = {}) {
  const assistantName = unnamed ? undefined : "Ivy";
  await act(async () => {
    dom.root.render(
      <I18nProvider value={createI18n(locale)}>
        <QueueContext.Provider value={{ client, refresh: () => { refreshed += 1; }, assistantName }}>{node}</QueueContext.Provider>
      </I18nProvider>,
    );
  });
}

const buttons = () => Array.from(dom.container.querySelectorAll("button")).map((b) => b.textContent);
const within = (selector: string) => dom.container.querySelector(selector)!;
const buttonIn = (root: Element, text: string) => Array.from(root.querySelectorAll("button")).find((b) => b.textContent === text)!;
const click = (text: string, root: Element = dom.container) => act(async () => { buttonIn(root, text).click(); });
const panel = () => dom.container.querySelector('.ivy[role="group"]');
const alert = () => dom.container.querySelector('[role="alert"]')?.textContent;
const typeInto = inputText;

describe("handing a mail to the assistant", () => {
  test("a mail with a wired mail.assistant shows Hand to {name}; one without it, or with it unwired, does not", async () => {
    await mount(<MailCard item={mail([handTo()])} />);
    expect(buttons()).toContain("Hand to Ivy");
    await mount(<MailCard item={mail([], { more: [handTo()] })} />);
    expect(buttons()).toContain("Hand to Ivy");
    await mount(<MailCard item={mail([])} />);
    expect(buttons().some((b) => b?.startsWith("Hand to"))).toBe(false);
    await mount(<MailCard item={mail([action("mail.assistant", false)])} />);
    expect(buttons().some((b) => b?.startsWith("Hand to"))).toBe(false);
  });

  test("names the assistant Cortex sends, or the assistant when it sends none", async () => {
    await mount(<MailCard item={mail([handTo()])} />, { unnamed: true });
    expect(buttons()).toContain("Hand to the assistant");
    await mount(<MailCard item={mail([handTo()])} />, { locale: "de" });
    expect(buttons()).toContain("An Ivy übergeben");
  });

  test("opens a panel with the line, an optional instruction box, the confirm button and Cancel; nothing is sent yet", async () => {
    await mount(<MailCard item={mail([handTo()])} />);
    await click("Hand to Ivy");
    const box = panel()!;
    expect(box.textContent).toContain("Ivy looks into this mail and drafts a reply. Nothing is sent.");
    const area = box.querySelector("textarea")!;
    expect(area.getAttribute("placeholder")).toBe("Optional: what Ivy should find out, or how to answer.");
    expect(area.maxLength).toBe(1000);
    expect(Array.from(box.querySelectorAll("button")).map((b) => b.textContent)).toEqual(["Hand to Ivy", "Cancel"]);
    expect(hands()).toEqual([]);
    await click("Cancel", box);
    expect(panel()).toBeNull();
    expect(hands()).toEqual([]);
  });

  test("confirming sends the key and a 32-character hex request id, adds the trimmed instruction only when there is one, shows Cortex's message and refreshes", async () => {
    await mount(<MailCard item={mail([handTo()])} />);
    await click("Hand to Ivy");
    await click("Hand to Ivy", panel()!);
    expect(dom.container.textContent).toContain("Handed to Ivy. The result comes back here as a card.");
    expect(panel()).toBeNull();
    expect(refreshed).toBe(1);

    await click("Hand to Ivy");
    await typeInto(panel()!.querySelector("textarea")!, "   ");
    await click("Hand to Ivy", panel()!);
    await click("Hand to Ivy");
    await typeInto(panel()!.querySelector("textarea")!, "  Find the March numbers.  ");
    await click("Hand to Ivy", panel()!);

    const [first, blank, written] = hands();
    expect(first).toEqual(["mail:1", undefined, expect.any(String)]);
    expect(blank?.[1]).toBeUndefined();
    expect(written?.[1]).toBe("Find the March numbers.");
  });

  test("a 409 keeps the panel open, shows Cortex's error and turns the button into Try again", async () => {
    client.seed("mail.hand", refused("Handing mail to Ivy is not set up on this stack: it needs the task writer, a task map, the draft command and a model lane.", 409));
    await mount(<MailCard item={mail([handTo()])} />);
    await click("Hand to Ivy");
    await click("Hand to Ivy", panel()!);
    expect(panel()).not.toBeNull();
    expect(alert()).toBe("Handing mail to Ivy is not set up on this stack: it needs the task writer, a task map, the draft command and a model lane.");
    expect(Array.from(panel()!.querySelectorAll("button")).map((b) => b.textContent)).toEqual(["Try again", "Cancel"]);
    expect(refreshed).toBe(0);
  });

  test("a retry after no answer resends the same request id; a retry after a refusal mints a new one", async () => {
    client.seed("mail.hand", refused("", 0));
    await mount(<MailCard item={mail([handTo()])} />);
    await click("Hand to Ivy");
    await click("Hand to Ivy", panel()!);
    await click("Try again", panel()!);
    client.seed("mail.hand", refused("Ivy is already working on this mail.", 409));
    await click("Try again", panel()!);
    await click("Try again", panel()!);
    const ids = hands().map((args) => args[2]);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).toBe(ids[0]);
    expect(ids[3]).not.toBe(ids[0]);
  });

  test("a mail the assistant is working on, or failed on, shows the hand-off line under the why line", async () => {
    const working = mail([], { handoff: { id: "h1", state: "working", line: "With Ivy since 10:02", since: NOW } });
    await mount(<MailCard item={working} />);
    const lines = Array.from(dom.container.querySelectorAll(".faint")).map((s) => s.textContent);
    expect(lines.slice(0, 2)).toEqual(["Because.", "With Ivy since 10:02"]);
    await mount(<MailCard item={mail([], { handoff: { id: "h1", state: "failed", line: "Ivy could not finish: timeout", since: NOW } })} />);
    expect(dom.container.textContent).toContain("Ivy could not finish: timeout");
    await mount(<MailCard item={mail([], { handoff: { id: "h1", state: "ready", line: "Ivy's findings and reply draft are ready in Catch-up.", since: NOW } })} />);
    expect(dom.container.textContent).not.toContain("ready in Catch-up");
  });
});

describe("the hand-off card", () => {
  test("a ready hand-off shows From {name}, the title, the findings, the draft and Save as draft, Edit, Discard", async () => {
    await mount(<HandoffCard item={ready()} />);
    expect(within(".eyebrow").textContent).toBe("From Ivy");
    expect(within(".q").textContent).toBe("Ivy drafted a reply to Ada: “Budget for next year”");
    expect(Array.from(dom.container.querySelectorAll('ul[aria-label="What Ivy found"] li')).map((li) => li.textContent)).toEqual(["The draft is in the shared folder.", "Ada needs it by Friday."]);
    expect(within(".handoff-draft").textContent).toBe("Hi Ada,\nI will look at it tomorrow.");
    expect(dom.container.querySelector(".handoff-draft textarea, textarea")).toBeNull();
    expect(buttons()).toEqual(["Save as draft", "Edit", "Discard"]);

    await mount(<HandoffCard item={ready()} />, { locale: "de" });
    expect(within(".eyebrow").textContent).toBe("Von Ivy");
    expect(buttons()).toEqual(["Als Entwurf speichern", "Bearbeiten", "Verwerfen"]);
  });

  test("offers only the actions Cortex wires", async () => {
    await mount(<HandoffCard item={ready({ actions: [{ id: "assistant.discard", role: "primary", wired: true }, action("assistant.approve", false)] })} />);
    expect(buttons()).toEqual(["Discard"]);
  });

  test("Save as draft sends assistant.approve with the card's key", async () => {
    client.seed("mail.send", { ok: true, data: { ok: true, message: "The draft is in your Work Drafts." } });
    await mount(<HandoffCard item={ready()} />);
    await click("Save as draft");
    expect(sends()).toEqual([{ action: "assistant.approve", key: "assistant:h1" }]);
    expect(dom.container.textContent).toContain("The draft is in your Work Drafts.");
  });

  test("Edit opens the draft in a box; Save this draft sends it as a draft and is disabled while the box is blank", async () => {
    await mount(<HandoffCard item={ready()} />);
    await click("Edit");
    const box = dom.container.querySelector("textarea")!;
    expect(box.value).toBe("Hi Ada,\nI will look at it tomorrow.");
    await typeInto(box, "   ");
    expect(buttonIn(dom.container, "Save this draft").disabled).toBe(true);
    await typeInto(box, "Hi Ada, thanks. Friday works.");
    await click("Save this draft");
    expect(sends()).toEqual([{ action: "draft", key: "assistant:h1", body: "Hi Ada, thanks. Friday works." }]);
  });

  test("Discard asks first, and only Yes, discard it sends assistant.discard", async () => {
    await mount(<HandoffCard item={ready()} />);
    await click("Discard");
    expect(sends()).toEqual([]);
    expect(buttons()).toEqual(["Save as draft", "Edit", "Discard", "Yes, discard it", "Cancel"]);
    await click("Cancel");
    expect(buttons()).toEqual(["Save as draft", "Edit", "Discard"]);
    await click("Discard");
    await click("Yes, discard it");
    expect(sends()).toEqual([{ action: "assistant.discard", key: "assistant:h1" }]);
  });

  test("a failed hand-off shows why and offers Ask {name} again from the served phrase, and Discard", async () => {
    await mount(<HandoffCard item={failedHandoff()} />);
    expect(dom.container.textContent).toContain("The model lane timed out.");
    expect(buttons()).toEqual(["Ask Ivy again", "Discard"]);
    await click("Ask Ivy again");
    expect(sends()).toEqual([{ action: "assistant.retry", key: "assistant:h2" }]);
    await mount(<HandoffCard item={failedHandoff()} />, { locale: "de" });
    expect(buttons()[0]).toBe("Ivy erneut fragen");
  });

  test("a refused approve, discard or retry keeps the card and shows Cortex's error", async () => {
    client.seed("mail.send", refused("The Desk no longer knows this hand-off.", 409));
    await mount(<HandoffCard item={ready()} />);
    await click("Save as draft");
    expect(alert()).toBe("The Desk no longer knows this hand-off.");
    await click("Discard");
    await click("Yes, discard it");
    expect(alert()).toBe("The Desk no longer knows this hand-off.");
    expect(buttons()).toContain("Yes, discard it");
    await mount(<HandoffCard item={failedHandoff()} />);
    await click("Ask Ivy again");
    expect(alert()).toBe("The Desk no longer knows this hand-off.");
    expect(within(".q").textContent).toBe("Ivy could not finish “Budget for next year” from Ada");
    expect(refreshed).toBe(0);
  });
});

test("the latest handoff offers govern an open editor and preserve the review warning", async () => {
  await mount(<HandoffCard item={ready()} />);
  await click("Edit");
  const update = ready({
    urgency: "waiting", attention: "update", actions: [action("assistant.discard")],
    handoff: { id: "h1", state: "ready", since: NOW, line: "Review", findings: ["A later reply supersedes this draft."], draft: "Earlier reply" },
  });
  await mount(<HandoffCard item={update} />);
  expect(dom.container.textContent).toContain("A later reply supersedes this draft.");
  expect(buttons()).toEqual(["Discard"]);
  expect(dom.container.querySelector("textarea")).toBeNull();
  await mount(<HandoffCard item={{ ...update, actions: [action("assistant.edit"), action("assistant.discard")] }} />);
  expect(buttons()).toEqual(["Edit", "Discard"]);
  await click("Edit");
  expect(dom.container.querySelector("textarea")?.value).toBe("Earlier reply");
  expect(sends()).toEqual([]);
});
