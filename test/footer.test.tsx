import { describe, expect, test } from "bun:test";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { DeskAgents, DeskCorrection, DeskView, MailSweep } from "@desk/types";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import { Footer } from "../src/ui/day/footer";
import { createI18n, I18nProvider, type Locale } from "../src/ui/i18n";
import { item, NOW, view } from "./fixtures/desk";
import { mountDom } from "./fixtures/dom";

const MIN = 60_000;

const sweep = (id: string): MailSweep => ({ id, kind: "sweep", basis: "sender", target: "archive", labelPhrase: { code: "mail.sweep-category", params: { category: "Newsletters" } }, title: "Newsletters", why: "Read none.", mails: [] });

const render = (desk: DeskView, opts: { locale?: Locale; open?: boolean } = {}) =>
  renderToStaticMarkup(
    <I18nProvider value={createI18n(opts.locale ?? "en")}>
      <Footer view={desk} client={createMemoryClient()} refresh={() => {}} now={NOW} defaultOpen={opts.open} />
    </I18nProvider>,
  );

const agents = (working: DeskAgents["working"]): DeskAgents => ({
  line: "Agents: 2 working, none waiting",
  working,
  waiting: 0,
});

describe("Footer", () => {
  const mails = [item({ key: "m1", kind: "mail" }), item({ key: "m2", kind: "mail" }), item({ key: "m3", kind: "mail" }), item({ key: "x", kind: "goal" })];

  test("the inbox line counts open mails and groups to let go", () => {
    const html = render(view({ items: mails, mailSweeps: [sweep("a")], mailDigests: [sweep("b")] }));
    expect(html).toContain("Inbox");
    expect(html).toContain("3 open mails · 2 groups to let go");
    expect(render(view({ items: mails.slice(0, 1), mailSweeps: [sweep("a")] }), { locale: "de" })).toContain("1 offene Mail · 1 Gruppe zum Weglegen");
  });

  test("with no mail and no groups the inbox is clear", () => {
    expect(render(view())).toContain("The inbox is clear.");
  });

  test("the routines line counts installed and waiting routines, and is absent without routines", () => {
    const routines = { installed: [{ title: "Morning mail" }, { title: "Weekly review" }], pending: [{ decisionId: "d1", impulseSummary: "A newsletter" }] };
    expect(render(view({ routines }))).toContain("Routines today</b> <span class=\"faint\">2 installed · 1 waiting for you");
    expect(render(view({ routines }), { locale: "de" })).toContain("2 eingerichtet · 1 wartet auf dich");
    expect(render(view())).not.toContain("Routines today");
    expect(render(view({ routines: null }))).not.toContain("Routines today");
  });

  test("the delegated line shows Cortex's line and a button to show the work", () => {
    const desk = view({ agents: agents([{ title: "Port the timeline", note: "in review", since: NOW - 75 * MIN }]) });
    const closed = render(desk);
    expect(closed).toContain("Delegated");
    expect(closed).toContain("Agents: 2 working, none waiting");
    expect(closed).toContain("Show delegated");
    expect(closed).not.toContain("Port the timeline");
  });

  test("open, the list shows title, note and how long ago each started, with Hide", () => {
    const desk = view({ agents: agents([{ title: "Port the timeline", note: "in review", since: NOW - 75 * MIN }, { title: "Sort mail", note: "", since: NOW - 5 * MIN }]) });
    const html = render(desk, { open: true });
    expect(html).toContain("Hide");
    expect(html).not.toContain("Show delegated");
    expect(html).toContain("Port the timeline</b> <span class=\"faint\">in review · started 1 h 15 min ago");
    expect(html).toContain("Sort mail</b> <span class=\"faint\">started 5 min ago");
    expect(render(desk, { open: true, locale: "de" })).toContain("in review · vor 1 Std. 15 Min. gestartet");
  });

  test("Keep in mind sits after the Delegated line, in German too", () => {
    const desk = view({ agents: agents([]), notes: [{ id: 7, text: "Call the bank", createdAt: NOW }] });
    const html = render(desk);
    expect(html.indexOf("Keep in mind")).toBeGreaterThan(html.indexOf("Delegated"));
    expect(html).toContain('aria-label="Put away Call the bank"');
    const de = render(desk, { locale: "de" });
    expect(de).toContain("Nicht vergessen");
    expect(de).toContain('aria-label="Call the bank weglegen"');
    expect(de).toContain(">Weglegen</button>");
  });

  test("with no working agents there is no button", () => {
    const html = render(view({ agents: { line: "Agents: not connected", working: [], waiting: 0 } }), { open: true });
    expect(html).toContain("Agents: not connected");
    expect(html).not.toContain("Show delegated");
    expect(html).not.toContain("Hide");
  });
});

describe("Ranking section", () => {
  const MEETINGS: DeskCorrection = { kind: "meeting", source: "calendar", mode: "less", label: "Meetings, from calendar", createdAt: NOW };
  const TANA: DeskCorrection = { kind: "reminder", source: "tana", mode: "always", label: "Reminders, from tana", createdAt: NOW };
  const UNDO = "Undo Less like this for Meetings, from calendar";
  const RESET = "The Desk ranks those items by its base rules again.";

  test("the rail lists each served correction with an Undo button named for it", () => {
    const html = render(view({ corrections: [MEETINGS, TANA] }));
    expect(html).toContain("<b>Ranking</b>");
    expect(html).toContain("Less like this: Meetings, from calendar");
    expect(html).toContain(`aria-label="${UNDO}"`);
    expect(html).toContain("Always first: Reminders, from tana");
    expect(html).toContain('aria-label="Undo Always show this first for Reminders, from tana"');
    const de = render(view({ corrections: [MEETINGS] }), { locale: "de" });
    expect(de).toContain("<b>Rangfolge</b>");
    expect(de).toContain("Weniger davon: Meetings, from calendar");
    expect(de).toContain('aria-label="Weniger davon für Meetings, from calendar rückgängig machen"');
    expect(de).toContain(">Rückgängig</button>");
  });

  test("with no corrections, or corrections absent, there is no Ranking heading", () => {
    expect(render(view({ corrections: [] }))).not.toContain("Ranking");
    expect(render(view())).not.toContain("Ranking");
  });

  async function mountFooter(client: MemoryClient, first: DeskView, run: (scope: HTMLElement, reads: () => number) => Promise<void>) {
    const dom = mountDom();
    let reads = 0;
    const show = (desk: DeskView) => {
      dom.root.render(
        <I18nProvider value={createI18n("en")}>
          <Footer view={desk} client={client} refresh={() => { reads += 1; void client.queue.desk().then((r) => { if (r.ok) show(r.data); }); }} now={NOW} />
        </I18nProvider>,
      );
    };
    await act(async () => { show(first); });
    try {
      await run(dom.container, () => reads);
    } finally {
      await dom.cleanup();
    }
  }
  const byLabel = (scope: ParentNode, label: string) => scope.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const settle = () => act(async () => { await Promise.resolve(); });

  test("Undo sends the DELETE for the row, shows Cortex's message and reads the Desk again; the row is gone", async () => {
    const client = createMemoryClient();
    client.seed("ranking.undo", { ok: true, data: { message: RESET, corrections: [] } });
    client.seed("queue.desk", { ok: true, data: view({ corrections: [] }) });
    await mountFooter(client, view({ corrections: [MEETINGS] }), async (scope, reads) => {
      await act(async () => { byLabel(scope, UNDO)!.click(); });
      await settle();
      expect(client.calls.filter((c) => c.name === "ranking.undo").map((c) => c.args)).toEqual([["meeting", "calendar"]]);
      expect(reads()).toBe(1);
      expect(scope.querySelector('[role="status"]')?.textContent).toBe(RESET);
      expect(scope.textContent).not.toContain("Meetings, from calendar");
      expect(scope.querySelector("b")?.textContent).not.toBe("Ranking");
    });
  });

  test("a 404 shows Cortex's error beside the row, the row stays and Undo works again", async () => {
    const client = createMemoryClient();
    client.seed("ranking.undo", { ok: false, status: 404, message: "There is no such correction." });
    await mountFooter(client, view({ corrections: [MEETINGS] }), async (scope, reads) => {
      await act(async () => { byLabel(scope, UNDO)!.click(); });
      expect(scope.querySelector('[role="alert"]')?.textContent).toBe("There is no such correction.");
      expect(reads()).toBe(0);
      expect(scope.textContent).toContain("Less like this: Meetings, from calendar");
      expect(byLabel(scope, UNDO)?.disabled).toBe(false);
      await act(async () => { byLabel(scope, UNDO)!.click(); });
      expect(client.calls.filter((c) => c.name === "ranking.undo")).toHaveLength(2);
    });
  });
});
