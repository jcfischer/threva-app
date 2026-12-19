import { act } from "react";
import { createMemoryClient } from "@desk/memory-client";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { mountDom } from "./fixtures/dom";
import { expect, test } from "bun:test";
import { newRequestId } from "@desk/client";
import { followResult, validReceipt } from "@desk/follow";
import { canOffer, FollowTask } from "../src/ui/conversation/follow";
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

test("a lost confirmation checks Day and retries only on request with the same UUID", async () => {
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
    if (lost) return { ok: false, message: null, status: 0 };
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
