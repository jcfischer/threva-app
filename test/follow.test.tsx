import { fakeClock } from "./fixtures/wall-clock";
import { act } from "react";
import { createMemoryClient } from "@desk/memory-client";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { mountDom } from "./fixtures/dom";
import { expect, test } from "bun:test";
import { newRequestId } from "@desk/client";
import { followResult, validReceipt } from "@desk/follow";
import { canOffer, DayReceipts, FollowTask } from "../src/ui/conversation/follow";
import { meta } from "./fixtures/conversation";

const conversationId = crypto.randomUUID();
const requestId = newRequestId();
const input = { conversationId, checkAt: 2000, version: "a".repeat(64) };
const receipt = { requestId, conversationId, checkAt: 2000, taskId: "task", status: "created", verifiedAt: 1500, due: false };

test("a current local web conversation started from a reminder is eligible", () => {
  const reminder = meta({ origin: { kind: "web", ref: "desk-card:reminder:4" } });
  expect(canOffer(reminder)).toBe(true);
  expect(canOffer({ ...reminder, state: "archived" })).toBe(false);
  expect(canOffer({ ...reminder, policy: "cloud" })).toBe(false);
  expect(canOffer(meta({ origin: { kind: "web", ref: "desk-card:mail:4" } }))).toBe(false);
});

test("an acknowledgement alone cannot verify the result or satisfy a different request", () => {
  const accept = (row: unknown) => followResult({ ok: true, data: { receipt: row } }, input, requestId).ok;
  expect(accept(receipt)).toBe(true);
  expect(accept({ ...receipt, taskId: undefined })).toBe(false);
  expect(accept({ ...receipt, verifiedAt: undefined })).toBe(false);
  expect(accept({ ...receipt, requestId: newRequestId() })).toBe(false);
  expect(accept({ ...receipt, conversationId: crypto.randomUUID() })).toBe(false);
  expect(accept({ ...receipt, checkAt: 2500 })).toBe(false);
  expect(validReceipt({ ...receipt, status: "pending", due: true })).toBe(false);
  expect(validReceipt({ requestId, conversationId, checkAt: 2000, status: "unknown", due: true })).toBe(true);
});

test.each([true, false])("lost confirmation retries only by request with the same UUID (receipt available: %s)", async available => {
  const dom = mountDom();
  const client = createMemoryClient();
  const click = async (text: string) => {
    const button = [...dom.container.querySelectorAll("button")].find(item => item.textContent === text);
    if (!button) throw new Error(text);
    await act(async () => { button.click(); });
  };
  let lost = true;
  client.seed("follow", (edit, id) => {
    if (!edit.version) return { ok: true, data: { preview: {
      version: input.version, title: "Proof", timeZone: "UTC", checkAt: edit.checkAt,
      authority: "my-day", destination: "inbox", existing: false,
    } } };
    if (lost) {
      client.seed("receipts", available ? { ok: true, data: { receipts: [{ requestId: id, conversationId, checkAt: edit.checkAt, status: "pending", due: false }] } } : { ok: false, message: null, status: 0 });
      return { ok: false, message: null, status: 0 };
    }
    return { ok: true, data: { receipt: { ...receipt, requestId: id, checkAt: edit.checkAt, status: "created" } } };
  });
  try {
    await act(async () => {
      dom.root.render(<I18nProvider value={createI18n("en")}><FollowTask id={conversationId} client={client} /></I18nProvider>);
    });
    await click("Preview Inbox task");
    await click("Cancel");
    expect(client.calls).toHaveLength(1);
    await click("Preview Inbox task");
    await click("Confirm Inbox task");
    expect(client.calls.map(call => call.name)).toEqual(["follow", "follow", "follow", "receipts"]);
    expect(dom.container.textContent).toContain("No verified result");
    lost = false;
    await click("Retry same request");
    expect(client.calls[4]?.args).toEqual(client.calls[2]?.args);
    expect(dom.container.textContent).toContain("Inbox task verified");
  } finally {
    await dom.cleanup();
  }
});

test("a stale Day still refreshes on return and opens each due receipt separately", async () => {
  const dom = mountDom();
  const client = createMemoryClient();
  const opened: string[] = [];
  let due = false;
  const rows = [conversationId, crypto.randomUUID()].map(id => ({
    conversationId: id, requestId: newRequestId(), checkAt: Date.now() + 10000, status: "pending" as const,
  }));
  client.seed("receipts", () => ({ ok: true, data: { receipts: rows.map(row => ({ ...row, due })) } }));
  try {
    await act(async () => {
      dom.root.render(<I18nProvider value={createI18n("en")}><DayReceipts client={client} snapshot={1} onOpen={id => opened.push(id)} /></I18nProvider>);
    });
    const history = dom.container.querySelector("details");
    if (!history) throw new Error("Missing receipt history");
    expect(history.querySelectorAll("button")).toHaveLength(0);
    await act(async () => {
      history.open = true;
      history.dispatchEvent(new window.Event("toggle"));
    });
    expect(history.querySelectorAll("button")).toHaveLength(2);
    due = true;
    await act(async () => { document.dispatchEvent(new window.Event("visibilitychange")); });
    expect(dom.container.querySelector("details")).toBeNull();
    const buttons = [...dom.container.querySelectorAll("button")];
    expect(new Set(buttons.map(button => button.textContent)).size).toBe(2);
    buttons.forEach(button => button.click());
    expect(opened).toEqual(rows.map(row => row.conversationId));
  } finally { await dom.cleanup(); }
});

test("conversation rechecks only its receipt at check-back and on return, without resubmitting", async () => {
  const dom = mountDom();
  const client = createMemoryClient();
  const clock = fakeClock(100000);
  const pending = { conversationId, requestId, checkAt: 0, status: "unknown" as const, due: false };
  client.seed("follow", (edit, id) => {
    if (!edit.version) return { ok: true, data: { preview: {
      version: input.version, title: "Proof", timeZone: "UTC", checkAt: edit.checkAt,
      authority: "my-day", destination: "inbox", existing: false,
    } } };
    Object.assign(pending, { requestId: id, checkAt: edit.checkAt });
    return { ok: true, data: { receipt: pending } };
  });
  const visible = () => act(async () => { document.dispatchEvent(new window.Event("visibilitychange")); });
  try {
    await act(async () => {
      dom.root.render(<I18nProvider value={createI18n("en")}><FollowTask id={conversationId} client={client} /></I18nProvider>);
    });
    for (let i = 0; i < 2; i++) await act(async () => { dom.container.querySelector("button")?.click(); });
    expect(dom.container.textContent).toContain("Check again at");
    const verified = { ...receipt, ...pending, status: "created" as const };
    client.seed("receipts", { ok: true, data: { receipts: [
      { ...verified, requestId: newRequestId() }, { ...pending, due: true },
    ] } });
    await act(async () => { clock.advance(3599999); });
    expect(client.calls).toHaveLength(2);
    await act(async () => { clock.advance(1); });
    expect(dom.container.textContent).toContain("Check now");
    client.seed("receipts", { ok: false, message: null, status: 0 });
    await visible();
    expect(dom.container.textContent).toContain("Could not check");
    client.seed("receipts", { ok: true, data: { receipts: [verified] } });
    await visible();
    expect(dom.container.textContent).toContain("Inbox task verified");
    client.seed("receipts", { ok: true, data: { receipts: [] } });
    await visible();
    expect(dom.container.textContent).toContain("no longer available");
    expect(client.calls.map(call => call.name)).toEqual(["follow", "follow", "receipts", "receipts", "receipts", "receipts"]);
  } finally {
    clock.restore();
    await dom.cleanup();
  }
});
