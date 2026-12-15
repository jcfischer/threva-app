import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act, type ReactNode } from "react";
import type { Result } from "@desk/client";
import { createMemoryClient, type MemoryClient, type ReplyOf } from "@desk/memory-client";
import type { DeskAction, DeskItem } from "@desk/types";
import { QueueContext } from "../src/ui/cards/act";
import { MailCard, SweepCard, UndoLine } from "../src/ui/cards/mail-cards";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { EMPTY_SESSION } from "../src/ui/queue/order";
import { EntryCard, QueueBody } from "../src/ui/queue/queue-view";
import { item, NOW, sweep, view } from "./fixtures/desk";
import { mountDom, type MountedDom } from "./fixtures/dom";

const action = (id: string, wired = true): DeskAction => ({ id, role: "secondary", wired });

const mail = (actions: DeskAction[], overrides: Partial<DeskItem> = {}): DeskItem =>
  item({ key: "mail:1", kind: "mail", actions, detail: { summary: "", links: [{ kind: "mail", url: "message:%3Cid%3E" }] }, ...overrides });

let dom: MountedDom;
let client: MemoryClient;
const ok = (data: Record<string, unknown> = {}) => ({ ok: true as const, data: { ok: true, ...data } });
const accepted = (message?: string): ReplyOf<"mail.inviteReply"> => ({ ok: true, data: message === undefined ? {} : { message } });
const refused = (message: string, status: number): Result<never> => ({ ok: false, message, status });
const sends = () => client.calls.filter((c) => c.name === "mail.send").map((c) => c.args[0]);
const invites = () => client.calls.filter((c) => c.name === "mail.inviteReply").map((c) => c.args);

beforeEach(() => {
  dom = mountDom();
  client = createMemoryClient();
  client.seed("mail.send", ok());
  client.seed("mail.inviteReply", accepted());
});
afterEach(async () => {
  await dom.cleanup();
});

async function mount(node: ReactNode, locale: "en" | "de" = "en") {
  await act(async () => {
    dom.root.render(
      <I18nProvider value={createI18n(locale)}>
        <QueueContext.Provider value={{ client, refresh: () => {} }}>{node}</QueueContext.Provider>
      </I18nProvider>,
    );
  });
}

const buttons = () => Array.from(dom.container.querySelectorAll("button")).map((b) => b.textContent);
const button = (text: string) => Array.from(dom.container.querySelectorAll("button")).find((b) => b.textContent === text)!;
const click = (text: string) => act(async () => { button(text).click(); });

describe("mail preview controls", () => {
  test("Snooze immediately offers times, and only selecting one writes", async () => {
    await mount(<MailCard item={mail([], { outcome: "ask" })} />);
    expect(dom.container.textContent).not.toContain("Suggested: Snooze");
    expect(button("Snooze").classList.contains("pri")).toBe(false);
    expect(button("Snooze").getAttribute("aria-expanded")).toBe("false");
    await click("Snooze");
    expect(button("Snooze").getAttribute("aria-expanded")).toBe("true");
    expect(buttons()).toEqual(expect.arrayContaining(["Later today", "Tomorrow", "Next week"]));
    await click("Cancel");
    expect(buttons()).not.toContain("Tomorrow");
    expect(sends()).toEqual([]);
    await click("Snooze");
    await click("Tomorrow");
    expect(sends()).toEqual([{ action: "snooze", key: "mail:1", until: { kind: "tomorrow" } }]);
    await mount(<MailCard item={mail([])} />, "de");
    await click("Später zeigen");
    expect(buttons()).toContain("Morgen");
  });

  test("only a mail link or a wired open action can open the original", async () => {
    const url = "https://news.example.com/unsubscribe";
    const detail: DeskItem["detail"] = { summary: "", links: [{ kind: "unsubscribe-page", url }, { kind: "mail", url: "javascript:bad()" }] };
    const actions = [{ ...action("mail.unsubscribe.page"), url }, { ...action("open", false), url: "message:disabled" }];
    await mount(<MailCard item={mail(actions, { detail })} />);
    expect(dom.container.textContent).not.toContain("Open in Mail");
    expect(dom.container.textContent).toContain("Open the unsubscribe page");
    const more = [{ ...action("open"), url: "message:original" }];
    await mount(<MailCard item={mail(actions, { detail, more, suspicious: true })} />);
    expect(dom.container.querySelector("a")?.getAttribute("href")).toBe("message:original");
    expect(dom.container.textContent).toMatch(/Looks suspicious.*Open in Mail.*Archive/);
    expect(sends()).toEqual([]);
  });
});

describe("the archive outcome", () => {
  test("is called Archive, and Archivieren in German, and moves the mail to the archive", async () => {
    await mount(<MailCard item={mail([])} />);
    expect(buttons()).toContain("Archive");
    expect(buttons()).not.toContain("Let go");
    await click("Archive");
    expect(sends()).toEqual([{ action: "move", key: "mail:1", target: "archive" }]);

    await mount(<MailCard item={mail([])} />, "de");
    expect(buttons()).toContain("Archivieren");
  });

  test("a sweep that archives says Archive all; a sweep to Trash keeps its wording", async () => {
    await mount(<SweepCard sweep={sweep({ mails: [{ key: "m1", from: "A", subject: "S" }] })} />);
    expect(buttons()).toEqual(["Archive all"]);
    await mount(<SweepCard sweep={sweep({ mails: [{ key: "m1", from: "A", subject: "S" }] })} />, "de");
    expect(buttons()).toEqual(["Alle archivieren"]);
    await mount(<SweepCard sweep={sweep({ target: "trash", mails: [{ key: "m1", from: "A", subject: "S" }] })} />);
    expect(buttons()).toEqual(["Let all go"]);
  });
});

describe("the mail actions Cortex lists", () => {
  const listed = [action("mail.archive"), action("mail.spam"), action("mail.trash"), action("invite.accept"), action("invite.decline")];

  test("appear as quiet buttons after Open in Mail, labelled from the catalog", async () => {
    await mount(<MailCard item={mail(listed)} />);
    const row = dom.container.querySelector('[role="group"]')!;
    const quiet = Array.from(row.querySelectorAll(".btn.quiet")).map((b) => b.textContent);
    expect(quiet).toEqual(["Spam", "Delete", "Accept", "Decline"]);

    await mount(<MailCard item={mail(listed)} />, "de");
    expect(buttons()).toEqual(expect.arrayContaining(["Spam", "Löschen", "Zusagen", "Absagen"]));
  });

  test("actions Cortex lists under more are found too", async () => {
    const it = mail([action("mail.archive"), action("mail.trash")], {
      more: [action("vip.add"), action("mail.spam"), action("mail.unimportant"), action("mail.snooze")],
    });
    await mount(<MailCard item={it} />);
    expect(buttons()).toEqual(["Archive", "Attach", "Draft a reply", "Snooze", "Spam", "Delete", "Unimportant sender"]);
    await click("Spam");
    expect(sends()).toEqual([{ action: "move", key: "mail:1", target: "junk" }]);
  });

  test("unlisted and unwired actions are not shown", async () => {
    await mount(<MailCard item={mail([action("mail.spam", false), action("invite.accept")])} />);
    expect(buttons()).toEqual(["Archive", "Attach", "Draft a reply", "Snooze", "Accept"]);
  });

  test("Spam and Delete move the mail to Junk and Trash and show what Cortex answers", async () => {
    client.seed("mail.send", (body: Record<string, unknown>) => ok({ message: `Moved to ${String(body.target)}.`, undo: "m7" }));
    await mount(<MailCard item={mail(listed)} />);
    await click("Spam");
    expect(dom.container.textContent).toContain("Moved to junk.");
    await click("Delete");
    expect(sends()).toEqual([
      { action: "move", key: "mail:1", target: "junk" },
      { action: "move", key: "mail:1", target: "trash" },
    ]);
    expect(dom.container.textContent).toContain("Moved to trash.");
  });

  test("a refused move shows Cortex's error on the card", async () => {
    client.seed("mail.send", refused("This mail is already in Junk.", 409));
    await mount(<MailCard item={mail(listed)} />);
    await click("Spam");
    expect(dom.container.querySelector('[role="alert"]')?.textContent).toBe("This mail is already in Junk.");
  });

  test("a spam move lands in the same undo flow as an archive", async () => {
    const done = [{ key: "mail-move:m7", action: "mail.move", undo: "m7", title: "Moved to Junk", message: "Moved to Junk: “Budget”", at: NOW - 1000, ok: true }];
    await mount(<UndoLine done={done} now={NOW} />);
    expect(dom.container.textContent).toContain("Moved to Junk: “Budget”");
    await click("Undo");
    expect(sends()).toEqual([{ action: "undo", move: "m7" }]);
  });

  test("an invitation answer is sent only after a second click, once per request id", async () => {
    client.seed("mail.inviteReply", refused("The reply command timed out.", 504));
    await mount(<MailCard item={mail(listed)} />);
    await click("Accept");
    expect(invites()).toEqual([]);
    expect(dom.container.textContent).toContain("This sends your answer to the organizer.");
    await click("Send the acceptance");
    expect(dom.container.querySelector('[role="alert"]')?.textContent).toBe("The reply command timed out.");
    client.seed("mail.inviteReply", accepted("Accepted. The event is in your calendar."));
    await click("Send the acceptance");
    expect(dom.container.textContent).toContain("Accepted. The event is in your calendar.");
    expect(dom.container.textContent).not.toContain("This sends your answer");
    const [first, second] = invites();
    expect(first).toEqual(["mail:1", "accept", expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)]);
    expect(second).toEqual(first!);
  });

  test("an invitation answer that failed with no response is retried with the same request id, a refused one is not", async () => {
    client.seed("mail.inviteReply", refused("", 0));
    await mount(<MailCard item={mail(listed)} />);
    await click("Accept");
    await click("Send the acceptance");
    await click("Send the acceptance");
    client.seed("mail.inviteReply", refused("Nope.", 409));
    await click("Send the acceptance");
    await click("Send the acceptance");
    const ids = invites().map((a) => a[2]);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).toBe(ids[0]);
    expect(ids[3]).not.toBe(ids[0]);
  });

  test("clicking Accept again after a timeout and a cancel keeps the same request id", async () => {
    client.seed("mail.inviteReply", refused("The reply command timed out.", 504));
    await mount(<MailCard item={mail(listed)} />);
    await click("Accept");
    await click("Send the acceptance");
    await click("Cancel");
    await click("Accept");
    await click("Send the acceptance");
    await click("Decline");
    await click("Send the decline");
    const [first, again, decline] = invites().map((a) => a[2]);
    expect(again).toBe(first);
    expect(decline).not.toBe(first);
  });

  test("declining can be cancelled before anything is sent", async () => {
    await mount(<MailCard item={mail(listed)} />, "de");
    await click("Absagen");
    expect(buttons()).toContain("Absage senden");
    await click("Abbrechen");
    expect(buttons()).not.toContain("Absage senden");
    expect(invites()).toEqual([]);
  });
});

describe("the sweep", () => {
  test("Enter-button sends the sweep through the named mail call, and shows a refusal", async () => {
    client.seed("mail.send", refused("The move command is missing.", 409));
    await mount(<SweepCard sweep={sweep({ mails: [{ key: "m1", from: "A", subject: "S" }] })} />);
    await click("Archive all");
    expect(sends()).toEqual([{ action: "sweep", sweep: "news", keys: ["m1"], target: "archive" }]);
    expect(dom.container.querySelector('[role="alert"]')?.textContent).toBe("The move command is missing.");
  });
});

describe("a mail waiting for an answer", () => {
  const waiting = (actions: DeskAction[]): DeskItem =>
    item({ key: "waiting:<id>", kind: "mail-waiting", title: "Budget question to Ada", why: "3 working days without an answer.", actions });
  const entry = (it: DeskItem) => <EntryCard entry={{ k: `i:${it.key}`, type: "item", item: it, fresh: false }} onDismissMeeting={() => {}} />;

  test("offers the waiting actions Cortex lists and posts them", async () => {
    client.seed("mail.send", ok({ message: "The Desk stopped waiting for an answer." }));
    const it = waiting([action("mail.draft"), action("waiting.snooze"), action("waiting.done"), { ...action("open"), url: "message:%3Cid%3E" }]);
    await mount(entry(it));
    expect(buttons()).toEqual(["Wait longer", "Done"]);
    expect(dom.container.textContent).toContain("Open in Mail");
    await click("Wait longer");
    await click("Done");
    expect(sends()).toEqual([{ action: "waiting.snooze", key: "waiting:<id>" }, { action: "waiting.done", key: "waiting:<id>" }]);
    expect(dom.container.textContent).toContain("The Desk stopped waiting for an answer.");

    await mount(entry(it), "de");
    expect(buttons()).toEqual(["Länger warten", "Erledigt"]);
  });

  test("leaves out waiting actions that are unlisted or unwired", async () => {
    await mount(entry({ ...waiting([action("waiting.snooze", false)]), more: [action("waiting.done", false)] }));
    expect(buttons()).toEqual([]);
  });
});

describe("the sender and list moves Cortex lists", () => {
  const moves = [action("mail.unimportant"), action("mail.unsubscribe"), action("mail.unsubscribe.rule"), action("mail.trust"), action("mail.report")];
  const page = (url: string): DeskAction => ({ ...action("mail.unsubscribe.page"), url });
  const quiet = () => Array.from(dom.container.querySelectorAll('[role="group"] .btn.quiet')).map((b) => b.textContent);
  const alert = () => dom.container.querySelector('[role="alert"]')?.textContent;

  test("show one button each after Spam and Delete, and none for a move Cortex does not list", async () => {
    await mount(<MailCard item={mail([action("mail.spam"), action("mail.trash"), ...moves])} />);
    expect(quiet()).toEqual(["Spam", "Delete", "Unimportant sender", "Unsubscribe", "Archive what this list sends", "Not phishing", "Report phishing"]);

    await mount(<MailCard item={mail([action("mail.trust", false)], { more: [action("mail.report")] })} />);
    expect(quiet()).toEqual(["Report phishing"]);

    await mount(<MailCard item={mail(moves)} />, "de");
    expect(quiet()).toEqual(["Unwichtiger Absender", "Abmelden", "Archivieren, was diese Liste schickt", "Kein Phishing", "Phishing melden"]);
  });

  test("the unsubscribe page is a link only when its URL is safe", async () => {
    await mount(<MailCard item={mail([page("https://news.example.com/unsubscribe?u=1")])} />);
    const link = Array.from(dom.container.querySelectorAll("a")).find((a) => a.textContent === "Open the unsubscribe page");
    expect(link?.getAttribute("href")).toBe("https://news.example.com/unsubscribe?u=1");
    expect(link?.getAttribute("target")).toBe("_blank");

    await mount(<MailCard item={mail([page("javascript:alert(1)")])} />);
    expect(dom.container.textContent).not.toContain("Open the unsubscribe page");
    expect(dom.container.querySelectorAll('a[href^="javascript"]')).toHaveLength(0);
  });

  test("Unimportant sender is sent at once, and a VIP refusal stays on the card", async () => {
    client.seed("mail.send", refused("Ada is on your VIP list, and VIPs always show. Remove them there first.", 409));
    await mount(<MailCard item={mail(moves)} />);
    await click("Unimportant sender");
    expect(sends()).toEqual([{ action: "unimportant", key: "mail:1" }]);
    expect(alert()).toBe("Ada is on your VIP list, and VIPs always show. Remove them there first.");
    expect(buttons()).toContain("Unimportant sender");
  });

  test("Not phishing asks first, and Cancel sends nothing", async () => {
    await mount(<MailCard item={mail(moves)} />);
    await click("Not phishing");
    expect(sends()).toEqual([]);
    expect(buttons()).toContain("Yes, it is not phishing");
    await click("Cancel");
    expect(buttons()).not.toContain("Yes, it is not phishing");
    await click("Not phishing");
    await click("Yes, it is not phishing");
    expect(sends()).toEqual([{ action: "not-phishing", key: "mail:1" }]);
  });

  test("Report phishing is sent at once and the card shows Cortex's message", async () => {
    client.seed("mail.send", ok({ message: "A report draft to abuse@example.org is in your example Drafts. Send it from there." }));
    await mount(<MailCard item={mail(moves)} />);
    await click("Report phishing");
    expect(sends()).toEqual([{ action: "report", key: "mail:1" }]);
    expect(dom.container.textContent).toContain("A report draft to abuse@example.org is in your example Drafts.");
    expect(buttons()).toContain("Report phishing");
  });

  test("Unsubscribe asks first and says it cannot be undone; Archive what this list sends does not ask", async () => {
    await mount(<MailCard item={mail(moves)} />);
    await click("Unsubscribe");
    expect(sends()).toEqual([]);
    expect(dom.container.textContent).toContain("This asks the list to take you off. It cannot be undone.");
    await click("Yes, unsubscribe");
    await click("Archive what this list sends");
    expect(sends()).toEqual([{ action: "unsubscribe", key: "mail:1" }, { action: "unsubscribe.rule", key: "mail:1" }]);

    await mount(<MailCard item={mail(moves)} />, "de");
    await click("Abmelden");
    expect(buttons()).toEqual(expect.arrayContaining(["Ja, abmelden", "Abbrechen"]));
  });

  test("a refused unsubscribe stays on the card with Cortex's text", async () => {
    client.seed("mail.send", refused("This list offers no one-click unsubscribe.", 409));
    await mount(<MailCard item={mail(moves)} />);
    await click("Unsubscribe");
    await click("Yes, unsubscribe");
    expect(alert()).toBe("This list offers no one-click unsubscribe.");
    client.seed("mail.send", refused("news.example.com answered 500.", 502));
    await click("Yes, unsubscribe");
    expect(alert()).toBe("news.example.com answered 500.");
    expect(buttons()).toContain("Unsubscribe");
  });
});

describe("the queue receipt", () => {
  const flagged = mail([action("mail.spam"), action("mail.trust")], { title: "Your parcel is waiting", suspicious: true });
  const queue = async (locale: "en" | "de" = "en") =>
    mount(<QueueBody state={{ view: view({ items: [flagged] }), studio: null, error: null }} session={EMPTY_SESSION} setSession={() => {}} now={NOW} />, locale);
  const receipt = () => dom.container.querySelector('.toast[role="status"]')?.textContent ?? "";

  test("Spam that Cortex lets block offers the domain, asks once more, then shows Cortex's answer", async () => {
    client.seed("mail.send", (body: Record<string, unknown>) =>
      body.action === "block" ? ok({ message: "Blocked @parcel.example: its mail now counts as unimportant." }) : ok({ message: "Moved to Junk.", undo: "m7", block: "@parcel.example" }));
    await queue();
    await click("Spam");
    expect(receipt()).toContain("Moved to Junk.");
    await click("Also block @parcel.example");
    expect(sends()).toEqual([{ action: "move", key: "mail:1", target: "junk" }]);
    await click("Yes, block @parcel.example");
    expect(sends().at(-1)).toEqual({ action: "block", move: "m7" });
    expect(receipt()).toContain("Blocked @parcel.example: its mail now counts as unimportant.");
    expect(buttons()).not.toContain("Yes, block @parcel.example");
  });

  test("a Spam answer without block offers no block", async () => {
    client.seed("mail.send", ok({ message: "Moved to Junk.", undo: "m7" }));
    await queue();
    await click("Spam");
    expect(buttons().some((b) => b?.includes("block"))).toBe(false);
    expect(dom.container.textContent).toContain("Moved to Junk.");
  });

  test("a refused block shows Cortex's text and no block button", async () => {
    client.seed("mail.send", (body: Record<string, unknown>) =>
      body.action === "block" ? refused("@parcel.example has a sender on your VIP list, and VIPs always show. Nothing was blocked.", 409) : ok({ message: "Moved to Junk.", undo: "m7", block: "@parcel.example" }));
    await queue("de");
    await click("Spam");
    await click("Auch @parcel.example blockieren");
    await click("Ja, @parcel.example blockieren");
    expect(receipt()).toContain("@parcel.example has a sender on your VIP list, and VIPs always show. Nothing was blocked.");
    expect(buttons().some((b) => b?.includes("blockieren"))).toBe(false);
  });

  test("Not phishing with undo puts a receipt with Undo in the queue, and Undo takes the trust back", async () => {
    client.seed("mail.send", (body: Record<string, unknown>) =>
      body.action === "not-phishing.undo" ? ok({ message: "The mail is flagged again." }) : ok({ message: "Not phishing: the Desk stops flagging this.", undo: "t1" }));
    await queue();
    await click("Not phishing");
    await click("Yes, it is not phishing");
    expect(receipt()).toContain("Not phishing: the Desk stops flagging this.");
    await click("Undo");
    expect(sends()).toEqual([{ action: "not-phishing", key: "mail:1" }, { action: "not-phishing.undo", trust: "t1" }]);
    expect(receipt()).toContain("The mail is flagged again.");
    await click("Close");
    expect(dom.container.querySelector('.toast[role="status"]')).toBeNull();
  });
});
