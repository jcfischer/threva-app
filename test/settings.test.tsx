import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act } from "react";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import type { Result } from "@desk/client";
import type { DeskCalendar, SenderRow } from "@desk/types";
import { App } from "../src/ui/app";
import { SettingsView } from "../src/ui/settings/view";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { inputText, mountDom, type MountedDom } from "./fixtures/dom";

let dom: MountedDom;
let client: MemoryClient;
let changes: number;

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const ADA: SenderRow = { address: "ada@example.org", label: "Ada" };
const WORK: DeskCalendar = { source: "calendar", name: "Work", calendarId: "w1", enabled: true, color: "#2563eb" };
const HOME: DeskCalendar = { source: "ical", name: "Home", enabled: false, color: "#16a34a" };
const NETWORK = "Cortex is not reachable. Threva keeps what it last saw and tries again.";

beforeEach(() => {
  dom = mountDom();
  client = createMemoryClient();
  changes = 0;
  client.seed("settings.vips", { ok: true, data: { vips: [ADA] } });
  client.seed("settings.unimportant", { ok: true, data: { unimportant: [] } });
  client.seed("settings.calendars", { ok: true, data: { calendars: [WORK, HOME] } });
});
afterEach(async () => {
  await dom.cleanup();
});

async function render() {
  await act(async () => {
    dom.root.render(
      <I18nProvider value={createI18n("en")}>
        <SettingsView client={client} onChange={() => { changes += 1; }} />
      </I18nProvider>,
    );
    await settle();
  });
}

const section = (name: string) => {
  const found = Array.from(dom.container.querySelectorAll("section")).find((s) => s.querySelector("h2")?.textContent === name);
  if (!found) throw new Error(`No section "${name}".`);
  return found;
};
const named = (root: Element, label: string) => {
  const found = Array.from(root.querySelectorAll<HTMLElement>("button, input")).find((el) => (el.getAttribute("aria-label") ?? el.textContent) === label);
  if (!found) throw new Error(`No control "${label}".`);
  return found;
};
const field = (root: Element, label: string) => {
  const found = Array.from(root.querySelectorAll("label")).find((l) => l.textContent === label)?.querySelector("input");
  if (!found) throw new Error(`No field "${label}".`);
  return found;
};
const press = async (el: HTMLElement) => { await act(async () => { el.click(); await settle(); }); };
const calls = (name: string) => client.calls.filter((c) => c.name === name).map((c) => c.args);
const items = (root: Element) => Array.from(root.querySelectorAll("li")).map((li) => li.querySelector("span")?.textContent);
const alertIn = (root: Element) => root.querySelector('[role="alert"]')?.textContent;

describe("Settings", () => {
  test("shows the three sections and reads each list", async () => {
    await render();
    expect(Array.from(dom.container.querySelectorAll("h2")).map((h) => h.textContent)).toEqual(["VIPs", "Unimportant senders", "Calendars"]);
    expect(client.calls.map((c) => c.name).sort()).toEqual(["settings.calendars", "settings.unimportant", "settings.vips"]);
  });

  test("a VIP shows its name and address, and Remove sends the address and shows the reply", async () => {
    client.seed("settings.removeVip", { ok: true, data: { vips: [{ address: "@example.ch", label: null }] } });
    await render();
    const vips = section("VIPs");
    expect(items(vips)).toEqual(["Adaada@example.org"]);
    await press(named(vips, "Remove ada@example.org"));
    expect(calls("settings.removeVip")).toEqual([["ada@example.org"]]);
    expect(items(vips)).toEqual(["@example.ch"]);
    expect(changes).toBe(1);
  });

  test("Add sends the trimmed address and the name, shows the reply and clears both fields", async () => {
    client.seed("settings.addVip", { ok: true, data: { vips: [ADA, { address: "@example.ch", label: "Example" }] } });
    await render();
    const vips = section("VIPs");
    await inputText(field(vips, "Address or @domain"), "  @example.ch ");
    await inputText(field(vips, "Name (optional)"), "Example");
    await press(named(vips, "Add"));
    expect(calls("settings.addVip")).toEqual([["@example.ch", "Example"]]);
    expect(items(vips)).toEqual(["Adaada@example.org", "Example@example.ch"]);
    expect(field(vips, "Address or @domain").value).toBe("");
    expect(field(vips, "Name (optional)").value).toBe("");
  });

  test("the unimportant list adds with an empty name as null and removes against its own calls", async () => {
    client.seed("settings.addUnimportant", { ok: true, data: { unimportant: [{ address: "news@shop.example", label: null }] } });
    client.seed("settings.removeUnimportant", { ok: true, data: { unimportant: [] } });
    await render();
    const list = section("Unimportant senders");
    expect(list.textContent).toContain("No one yet.");
    await inputText(field(list, "Address or @domain"), "news@shop.example");
    await press(named(list, "Add"));
    expect(calls("settings.addUnimportant")).toEqual([["news@shop.example", null]]);
    expect(items(list)).toEqual(["news@shop.example"]);
    await press(named(list, "Remove news@shop.example"));
    expect(calls("settings.removeUnimportant")).toEqual([["news@shop.example"]]);
    expect(list.textContent).toContain("No one yet.");
    expect(calls("settings.addVip")).toEqual([]);
  });

  test("a refused address shows Cortex's text, keeps what was typed and leaves the list", async () => {
    const error = "address must be an email address or a domain such as @example.ch";
    client.seed("settings.addVip", { ok: false, status: 400, message: error });
    await render();
    const vips = section("VIPs");
    await inputText(field(vips, "Address or @domain"), "not an address");
    await press(named(vips, "Add"));
    expect(alertIn(vips)).toBe(error);
    expect(field(vips, "Address or @domain").value).toBe("not an address");
    expect(items(vips)).toEqual(["Adaada@example.org"]);
    expect(changes).toBe(0);
  });

  test("a calendar row is a checked switch with a colour; unchecking sends exactly its identity and enabled", async () => {
    client.seed("settings.changeCalendar", { ok: true, data: { calendars: [{ ...WORK, enabled: false }, HOME] } });
    await render();
    const calendars = section("Calendars");
    const work = named(calendars, "Show Work (calendar)") as HTMLInputElement;
    expect(work.checked).toBe(true);
    expect((named(calendars, "Colour for Work (calendar)") as HTMLInputElement).type).toBe("color");
    await press(work);
    expect(calls("settings.changeCalendar")).toEqual([[{ source: "calendar", name: "Work", calendarId: "w1", enabled: false }]]);
    expect((named(calendars, "Show Work (calendar)") as HTMLInputElement).checked).toBe(false);
    expect(changes).toBe(1);
  });

  test("a row without calendarId leaves the field out, and a picked colour sends on change", async () => {
    client.seed("settings.changeCalendar", (change) => ({ ok: true, data: { calendars: [WORK, { ...HOME, ...change }] } }));
    await render();
    const calendars = section("Calendars");
    await press(named(calendars, "Show Home (ical)"));
    const colour = named(calendars, "Colour for Home (ical)") as HTMLInputElement;
    await act(async () => {
      colour.value = "#ff0000";
      colour.dispatchEvent(new window.Event("input", { bubbles: true }));
      await settle();
    });
    expect(calls("settings.changeCalendar")).toHaveLength(1);
    await act(async () => {
      colour.dispatchEvent(new window.Event("change", { bubbles: true }));
      await settle();
    });
    expect(calls("settings.changeCalendar")).toEqual([
      [{ source: "ical", name: "Home", enabled: true }],
      [{ source: "ical", name: "Home", color: "#ff0000" }],
    ]);
    expect((named(calendars, "Colour for Home (ical)") as HTMLInputElement).value).toBe("#ff0000");
  });

  test("a refused calendar change shows the error and the switch goes back to the served state", async () => {
    const error = "This calendar has not been reported by a source.";
    client.seed("settings.changeCalendar", { ok: false, status: 404, message: error });
    await render();
    const calendars = section("Calendars");
    await press(named(calendars, "Show Work (calendar)"));
    expect(alertIn(calendars)).toBe(error);
    expect((named(calendars, "Show Work (calendar)") as HTMLInputElement).checked).toBe(true);
    expect(changes).toBe(0);
  });

  test("a failed read shows its error in that section only", async () => {
    client.seed("settings.vips", { ok: false, status: 503, message: "The Desk database is busy." });
    client.seed("settings.calendars", { ok: false, status: 0, message: null });
    client.seed("settings.addUnimportant", { ok: true, data: { unimportant: [{ address: "@shop.example", label: null }] } });
    await render();
    expect(alertIn(section("VIPs"))).toBe("The Desk database is busy.");
    expect(alertIn(section("Calendars"))).toBe(NETWORK);
    const list = section("Unimportant senders");
    expect(alertIn(list)).toBeUndefined();
    await inputText(field(list, "Address or @domain"), "@shop.example");
    await press(named(list, "Add"));
    expect(items(list)).toEqual(["@shop.example"]);
  });

  test("a section's controls stay disabled while its write is in flight", async () => {
    let answer: (r: Result<{ vips: SenderRow[] }>) => void = () => undefined;
    client.seed("settings.removeVip", () => new Promise((resolve) => { answer = resolve; }));
    await render();
    const vips = section("VIPs");
    await press(named(vips, "Remove ada@example.org"));
    const controls = () => Array.from(vips.querySelectorAll<HTMLInputElement | HTMLButtonElement>("button, input"));
    expect(controls().every((c) => c.disabled)).toBe(true);
    expect((named(section("Calendars"), "Show Work (calendar)") as HTMLInputElement).disabled).toBe(false);
    await act(async () => { answer({ ok: true, data: { vips: [ADA] } }); await settle(); });
    expect((named(vips, "Remove ada@example.org") as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("the account menu", () => {
  async function app() {
    await act(async () => {
      dom.root.render(<I18nProvider value={createI18n("en")}><App client={client} /></I18nProvider>);
      await settle();
    });
  }
  const button = (label: string) => named(dom.container, label);

  test("Settings opens from the Account menu, not the View switch, and Back returns", async () => {
    await app();
    const views = dom.container.querySelector('[role="group"][aria-label="View"]');
    expect(views?.textContent).not.toContain("Settings");
    await press(button("Account"));
    await press(button("Settings"));
    expect(Array.from(dom.container.querySelectorAll("h2")).map((h) => h.textContent)).toEqual(["VIPs", "Unimportant senders", "Calendars"]);
    expect(client.calls.map((c) => c.name)).toEqual(expect.arrayContaining(["settings.vips", "settings.unimportant", "settings.calendars"]));
    expect(dom.container.querySelector(".wrap-body")?.hasAttribute("hidden")).toBe(true);
    await press(button("Back"));
    expect(dom.container.querySelector(".settings")).toBeNull();
    expect(dom.container.querySelector(".wrap-body")?.hasAttribute("hidden")).toBe(false);
  });

  test("About moved into the Account menu and Escape closes it", async () => {
    await app();
    expect(dom.container.querySelector(".about-panel")).toBeNull();
    await press(button("Account"));
    await press(button("About"));
    expect(dom.container.querySelector(".about-panel")).not.toBeNull();
    await act(async () => { document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" })); await settle(); });
    expect(dom.container.querySelector(".about-panel")).toBeNull();
  });

  test("a successful write in Settings reads the Desk again", async () => {
    client.seed("settings.removeVip", { ok: true, data: { vips: [] } });
    await app();
    await press(button("Account"));
    await press(button("Settings"));
    const before = client.calls.filter((c) => c.name === "queue.desk" || c.name === "desk").length;
    await press(button("Remove ada@example.org"));
    expect(client.calls.filter((c) => c.name === "queue.desk" || c.name === "desk").length).toBeGreaterThan(before);
  });
});
