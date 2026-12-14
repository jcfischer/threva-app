import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act } from "react";
import type { Result } from "@desk/client";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import type { DeskView, MailRound, MailRoundAnswer, MailSweep } from "@desk/types";
import { QueueContext } from "../src/ui/cards/act";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { EMPTY_SESSION, type Session } from "../src/ui/queue/order";
import { QueueBody } from "../src/ui/queue/queue-view";
import { item, NOW, view } from "./fixtures/desk";
import { mountDom, type MountedDom } from "./fixtures/dom";

const ZONE = "Europe/Zurich";
const LATER_TODAY = "2026-11-13T12:30:00.000Z";
const TOMORROW = "2026-11-14T07:30:00.000Z";

const round = (overrides: Partial<MailRound> = {}): MailRound => ({
  id: "round-1",
  revision: 4,
  due: true,
  nextScheduledAt: LATER_TODAY,
  waiting: 0,
  groups: [],
  mails: [
    { key: "mail:a", from: "Ada", subject: "Budget for next year", url: "message:%3Ca%3E" },
    { key: "mail:b", from: "Grace", subject: "Offsite in March", url: "javascript:alert(1)" },
  ],
  unavailable: { mail: [], calendar: [] },
  ...overrides,
});

const newsletters: MailSweep = {
  id: "news",
  kind: "sweep",
  basis: "list",
  target: "archive",
  title: "Newsletters from this week",
  why: "You let mail like this go before.",
  mails: [
    { key: "mail:n1", from: "News A", subject: "Issue 1" },
    { key: "mail:n2", from: "News B", subject: "Issue 2" },
    { key: "mail:n3", from: "News C", subject: "Issue 3" },
  ],
};

const desk = (mailRound: MailRound | undefined, extra: Partial<DeskView> = {}): DeskView =>
  view({
    timeZone: ZONE,
    items: [item({ key: "mail:a", kind: "mail", title: "Ada wrote: Budget for next year", score: 50, actions: [{ id: "mail.spam", role: "secondary", wired: true }] })],
    ...(mailRound ? { mailRound } : {}),
    ...extra,
  });

let dom: MountedDom;
let client: MemoryClient;
let refreshed = 0;

beforeEach(() => {
  dom = mountDom();
  client = createMemoryClient();
  refreshed = 0;
});
afterEach(async () => {
  await dom.cleanup();
});

async function mount(deskView: DeskView, locale: "en" | "de" = "en") {
  let session: Session = EMPTY_SESSION;
  const render = () => {
    dom.root.render(
      <I18nProvider value={createI18n(locale)}>
        <QueueContext.Provider value={{ client, refresh: () => { refreshed += 1; } }}>
          <QueueBody state={{ view: deskView, studio: null, error: null }} session={session} setSession={(next) => { session = next; render(); }} now={NOW} />
        </QueueContext.Provider>
      </I18nProvider>,
    );
  };
  await act(async () => { render(); });
}

const text = () => dom.container.textContent ?? "";
const card = () => dom.container.querySelector(".card")!;
const button = (name: string, root: Element = dom.container) => Array.from(root.querySelectorAll("button")).find((b) => b.textContent === name);
const click = (name: string, root?: Element) => act(async () => { button(name, root)!.click(); });
const roundCalls = () => client.calls.filter((c) => c.name.startsWith("mail.round"));
const answer = (data: MailRoundAnswer): Result<MailRoundAnswer> => ({ ok: true, data });

describe("the round card", () => {
  test("opens with the round's first sweep group, limited to the mails still in the round", async () => {
    await mount(desk(round({ groups: [{ id: "news", mails: ["mail:n1", "mail:n2", "mail:gone"] }], mails: [
      { key: "mail:n1", from: "News A", subject: "Issue 1", groupId: "news" },
      { key: "mail:n2", from: "News B", subject: "Issue 2", groupId: "news" },
      { key: "mail:a", from: "Ada", subject: "Budget for next year" },
    ] }), { mailSweeps: [newsletters] }));
    expect(card().querySelector(".eyebrow")?.textContent).toBe("Go through mail");
    expect(card().querySelector(".pill")?.textContent).toBe("3 left");
    expect(text()).toContain("Archive all 2?");
    expect(text()).toContain("News B: Issue 2");
    expect(text()).not.toContain("Issue 3");
    expect(button("Put back")).toBeUndefined();
    client.seed("mail.send", { ok: true, data: { ok: true } });
    await click("Archive all");
    expect(client.calls.filter((c) => c.name === "mail.send").map((c) => c.args[0])).toEqual([{ action: "sweep", sweep: "news", keys: ["mail:n1", "mail:n2"], target: "archive" }]);
  });

  test("a group with no mail left in the round, or none the Desk serves, gives way to the mails", async () => {
    await mount(desk(round({ groups: [{ id: "news", mails: ["mail:gone"] }, { id: "unserved", mails: ["mail:b"] }] }), { mailSweeps: [newsletters] }));
    expect(text()).toContain("Ada wrote: Budget for next year");
    expect(button("Put back")).toBeDefined();
  });

  test("then shows the first mail as the mail card with its actions, and Put back", async () => {
    await mount(desk(round()));
    expect(card().querySelector(".eyebrow")?.textContent).toBe("Go through mail");
    expect(card().querySelector(".pill")?.textContent).toBe("2 left");
    for (const name of ["Archive", "Draft a reply", "Spam", "Put back"]) expect(button(name, card())).toBeDefined();
    expect(text()).toContain("Ada wrote: Budget for next year");
  });

  test("a member the Desk lists no item for shows its sender, subject, a safe Open in Mail link and Put back", async () => {
    const thin = round({ mails: [{ key: "mail:t", from: "Linus", subject: "Patch review", url: "message:%3Ct%3E" }] });
    await mount(desk(thin));
    expect(text()).toContain("Patch review");
    expect(text()).toContain("Linus");
    expect(card().querySelector("a")?.getAttribute("href")).toBe("message:%3Ct%3E");
    expect(button("Put back", card())).toBeDefined();
    await mount(desk(round({ mails: [{ key: "mail:u", from: "Mallory", subject: "Click", url: "javascript:alert(1)" }] })));
    expect(card().querySelector("a")).toBeNull();
  });

  test("Put back sends the round, its revision and the key, then shows the next round time with Undo and refreshes", async () => {
    client.seed("mail.roundPutBack", answer({ message: "Put back.", messagePhrase: { code: "mail.put-back", params: { nextAt: LATER_TODAY } }, undo: "tok-1" }));
    client.seed("mail.roundUndo", answer({ message: "Restored.", messagePhrase: { code: "mail.put-back-undone" } }));
    await mount(desk(round()));
    await click("Put back");
    const [put] = roundCalls();
    expect(put?.name).toBe("mail.roundPutBack");
    expect(put?.args[0]).toEqual({ roundId: "round-1", revision: 4, key: "mail:a" });
    expect(refreshed).toBe(1);
    const receipt = dom.container.querySelector(".toast")!;
    expect(receipt.textContent).toContain("Put back. Next round at 01:30 PM.");
    await click("Undo", receipt);
    const undo = roundCalls()[1];
    expect(undo?.name).toBe("mail.roundUndo");
    expect(undo?.args[0]).toBe("tok-1");
    expect(undo?.args[1]).not.toBe(put?.args[1]);
    expect(dom.container.querySelector(".toast")?.textContent).toContain("Back in this round.");
    expect(refreshed).toBe(2);
  });

  test("an undo that lands in the next round says the mail stays first there", async () => {
    client.seed("mail.roundPutBack", answer({ messagePhrase: { code: "mail.put-back", params: { nextAt: TOMORROW } }, undo: "tok-2" }));
    client.seed("mail.roundUndo", answer({ messagePhrase: { code: "mail.put-back-next-round" } }));
    await mount(desk(round()));
    await click("Put back");
    expect(dom.container.querySelector(".toast")?.textContent).toContain("Put back. Next round at Sat 08:30 AM.");
    await click("Undo", dom.container.querySelector(".toast")!);
    expect(dom.container.querySelector(".toast")?.textContent).toContain("It stays first in the next round.");
  });

  test("a retry after a lost answer resends the first request id", async () => {
    let attempts = 0;
    client.seed("mail.roundPutBack", () => (++attempts === 1 ? { ok: false, message: null, status: 0 } : answer({ undo: "tok" })));
    await mount(desk(round()));
    await click("Put back");
    await click("Put back");
    const [first, second] = roundCalls();
    expect(second?.args[1]).toBe(first?.args[1]);
  });

  test("a stale revision refreshes the queue, shows Cortex's error and sends nothing else", async () => {
    client.seed("mail.roundPutBack", { ok: false, message: "The round changed. Look again.", status: 409 });
    await mount(desk(round()));
    await click("Put back");
    expect(refreshed).toBe(1);
    expect(card().querySelector('[role="alert"]')?.textContent).toBe("The round changed. Look again.");
    expect(roundCalls()).toHaveLength(1);
    expect(dom.container.querySelector(".toast")).toBeNull();
  });

  test("names what waits for the next round and which sources could not be read", async () => {
    await mount(desk(round({ waiting: 3, unavailable: { mail: ["work-mail"], calendar: ["work-cal"] } })));
    expect(card().textContent).toContain("3 more wait for the next round.");
    expect(card().textContent).toContain("Some mail could not be read, so this round may be incomplete.");
    expect(card().textContent).toContain("The calendar could not be read, so the next round time is not checked against meetings.");
  });

  test("Not now shows the round's next mail, and pulling the round back does not return the mail just passed", async () => {
    await mount(desk(round(), { items: [
      item({ key: "mail:a", kind: "mail", title: "Ada wrote: Budget for next year", score: 50 }),
      item({ key: "other", kind: "reminder", title: "Water the plants", score: 1 }),
    ] }));
    expect(card().textContent).toContain("Budget for next year");
    await click("Esc Not now");
    expect(card().querySelector(".eyebrow")?.textContent).toBe("Go through mail");
    expect(card().textContent).toContain("Offsite in March");
    await click("Esc Not now");
    expect(card().textContent).toContain("Water the plants");
    await click("Go through mail: 2 left");
    expect(card().textContent).toContain("Budget for next year");
  });

  test("Not now stays available on a round with more than one mail even when it is the only card", async () => {
    await mount(desk(round()));
    expect(button("Esc Not now")?.disabled).toBe(false);
    await click("Esc Not now");
    expect(card().textContent).toContain("Offsite in March");
    expect(button("Esc Not now")?.disabled).toBe(false);
    await click("Esc Not now");
    expect(card().textContent).toContain("Budget for next year");
  });

  test("speaks German", async () => {
    await mount(desk(round({ waiting: 1 })), "de");
    expect(card().querySelector(".eyebrow")?.textContent).toBe("Mail durchgehen");
    expect(card().querySelector(".pill")?.textContent).toBe("noch 2");
    expect(button("Zurücklegen")).toBeDefined();
    expect(card().textContent).toContain("1 weitere wartet auf die nächste Runde.");
  });
});

describe("when no round is open", () => {
  test("the why line says when the next round is, in the Desk's time zone", async () => {
    await mount(desk(round({ due: false })));
    expect(dom.container.querySelector(".whyline")?.textContent).toContain("Next round at 01:30 PM");
    expect(dom.container.querySelector(".card")?.textContent ?? "").not.toContain("Go through mail");
  });

  test("adds the weekday when the next round is not today", async () => {
    await mount(desk(round({ due: true, mails: [], nextScheduledAt: TOMORROW })));
    expect(dom.container.querySelector(".whyline")?.textContent).toContain("Next round at Sat 08:30 AM");
  });

  test("an empty round with unreadable mail says so instead of looking clear", async () => {
    await mount(desk(round({ mails: [], unavailable: { mail: ["work-mail"], calendar: [] } })));
    expect(text()).toContain("Some mail could not be read, so this round may be incomplete.");
  });

  test("keeps an arbitrary mailbox visible when both unavailable lists include its reader", async () => {
    await mount(desk(round({ mails: [], unavailable: { mail: ["letters"], calendar: ["letters"] } })));
    expect(text()).toContain("Could not refresh letters.");
    expect(text()).not.toContain("Nothing needs you right now.");
  });

  test("a calendar-only failure does not mark the inbox unavailable", async () => {
    await mount(desk(round({ mails: [], unavailable: { mail: [], calendar: ["events"] } })));
    expect(text()).not.toContain("Check your inbox directly");
    expect(text()).toContain("The calendar could not be read");
  });

  test("an older Cortex without rounds shows no next-round line", async () => {
    await mount(desk(undefined));
    expect(text()).not.toContain("Next round");
    expect(card().querySelector(".eyebrow")?.textContent).toBe("Mail");
  });
});
