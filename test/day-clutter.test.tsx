import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { createClient } from "@desk/client";
import type { DeskView } from "@desk/types";
import { DayView, Header } from "../src/ui/app";
import { BriefingView } from "../src/ui/day/briefing-view";
import { createI18n, I18nProvider, type Locale } from "../src/ui/i18n";
import { around } from "../src/ui/queue/around";
import { buildQueue, EMPTY_SESSION, pin } from "../src/ui/queue/order";
import { afterMeeting, item, NOW, view } from "./fixtures/desk";

const PROPOSAL = "Read the agent's proposal on the issue and accept or refuse it";
const FAILURE = "The worker failed because it left an untracked file.";

const failed = () => item({
  key: "run", kind: "agent-failed", source: "ranger", title: "Prepare the preview", why: PROPOSAL,
  detail: { summary: FAILURE, links: [] },
});

const render = (data: DeskView, key?: string, locale: Locale = "en") => renderToStaticMarkup(
  <I18nProvider value={createI18n(locale)}>
    <DayView client={createClient(async () => new Response("{}"))} state={{ view: data, studio: null, error: null, refresh: () => {} }}
      session={key ? pin(EMPTY_SESSION, key) : EMPTY_SESSION} setSession={() => {}} now={NOW} />
  </I18nProvider>,
);

const brief = (data: DeskView, locale: Locale = "en") => renderToStaticMarkup(
  <I18nProvider value={createI18n(locale)}>
    <BriefingView view={data} queue={buildQueue(data, null, EMPTY_SESSION, NOW)} now={NOW} onPull={() => {}} />
  </I18nProvider>,
);

const count = (html: string, text: string) => html.split(text).length - 1;

describe("Why now describes the card shown", () => {
  test("a failed agent card that shows its failure carries no contradicting Why now line", () => {
    const data = view({ items: [failed()] });
    expect(around(buildQueue(data, null, EMPTY_SESSION, NOW)).why).toBeNull();
    const html = render(data);
    expect(html).toContain(FAILURE);
    expect(html).not.toContain(PROPOSAL);
    expect(html).not.toContain("Why now:");
  });

  test("the briefing does not quote a reason the lead card replaces", () => {
    const html = brief(view({ items: [failed()] }));
    expect(html).toContain("Prepare the preview");
    expect(html).not.toContain(PROPOSAL);
  });

  test.each([
    ["whyContent.reason", { kind: "agent-blocked", suggestion: "Restore the checkout.", whyContent: { reason: "The synthetic checkout is missing." } }, "The synthetic checkout is missing."],
    ["explanation.sentence", { kind: "agent-blocked", explanation: { sentence: "The synthetic run needs a ruling.", choices: [] } }, "The synthetic run needs a ruling."],
    ["question.reason", { kind: "escalation", question: { condition: "A synthetic condition.", reason: "The synthetic question needs you." } }, "The synthetic question needs you."],
  ] as const)("a card body from %s replaces the Why now line and the briefing reason", (_path, extra, body) => {
    const data = view({ items: [item({ key: "run", source: "ranger", why: PROPOSAL, ...extra } as Parameters<typeof item>[0])] });
    const html = render(data);
    expect(html).toContain(body);
    expect(html).not.toContain(PROPOSAL);
    expect(html).not.toContain("Why now:");
    expect(brief(data)).not.toContain(PROPOSAL);
  });

  test("an agent card that shows its own reason keeps the Why now line", () => {
    const data = view({ items: [item({ key: "blocked", kind: "agent-blocked", source: "ranger", why: "Needs your answer." })] });
    expect(render(data)).toContain("Why now:</b> Needs your answer.");
    expect(brief(data)).toContain("Needs your answer.");
  });
});

describe("one Not now control", () => {
  test("the button shows its Esc shortcut and the hint row does not repeat it", () => {
    const html = render(view({ items: [item({ key: "decide", kind: "decision" })] }));
    expect(count(html, "Not now")).toBe(1);
    expect(html).toContain('aria-keyshortcuts="Escape"');
    expect(html).toMatch(/<button[^>]*aria-keyshortcuts="Escape"[^>]*><kbd aria-hidden="true">Esc<\/kbd> Not now<\/button>/);
    expect(html).not.toContain('class="keyhint"');
  });

  test("Enter acts keep their hint, and the dismissal Esc stays in the hint", () => {
    const withAfter = view({ items: [afterMeeting("ended", "Board call")], today: [{ key: "ended", kind: "meeting", title: "Board call", at: NOW - 3600000, end: NOW - 300000 }] });
    const html = render(withAfter);
    expect(html).toContain('<div class="keyhint"><span><kbd>Esc</kbd> Nothing to note</span></div>');
    expect(count(html, "Not now")).toBe(1);
    expect(html).toContain("<button type=\"button\" class=\"btn quiet\" disabled=\"\">Not now</button>");
    expect(html).not.toContain("Esc</kbd> Not now");
  });

  test("German shows one Nicht jetzt", () => {
    const html = render(view({ items: [item({ key: "decide", kind: "decision" })] }), undefined, "de");
    expect(count(html, "Nicht jetzt")).toBe(1);
  });
});

describe("ranking controls say what they do", () => {
  const correction = { kind: "meeting", source: "calendar", mode: "less", label: "Meetings, from calendar", createdAt: NOW } as const;

  test("the card menu is named for the change, in both languages", () => {
    const data = view({ items: [item({ key: "decide", kind: "decision" })] });
    expect(render(data)).toContain(">Change ranking</button>");
    expect(render(data, undefined, "de")).toContain(">Rangfolge ändern</button>");
  });

  test("served corrections sit in a disclosure whose summary counts them", () => {
    const html = render(view({ corrections: [correction, { ...correction, source: "tana", kind: "reminder", mode: "always" }] }));
    expect(html).toContain("<details");
    expect(html).toContain("<summary>Ranking: 2 changes</summary>");
    expect(html).toContain("Less like this: Meetings, from calendar");
    expect(render(view({ corrections: [correction] }))).toContain("<summary>Ranking: 1 change</summary>");
    expect(render(view({ corrections: [correction] }), undefined, "de")).toContain("<summary>Rangfolge: 1 Änderung</summary>");
  });
});

describe("delegated work has one wording and one place", () => {
  const data = view({
    items: [item({ key: "decide", kind: "decision" })],
    agents: { line: "1 agent working, 17 waiting on you", working: [{ title: "Prepare handout", note: "", since: NOW }], waiting: 17 },
  });

  test("the briefing and the side column both lead with Delegated", () => {
    const html = brief(data);
    expect(html).toContain("Delegated · 1 working");
    expect(html).not.toContain("delegated task");
    expect(brief(data, "de")).toContain("Delegiert · 1 in Arbeit");
  });

  test("the side column offers delegated work once and no Show delegated button", () => {
    const html = render(data);
    expect(html).not.toContain("Show delegated");
    expect(count(html, ">Delegated work</button>")).toBe(1);
    expect(html.slice(html.indexOf('<aside class="rail"'))).toContain(">Delegated work</button>");
  });

  test("the lead card comes before every delegated entry point in the page", () => {
    const html = render(data);
    expect(html.indexOf('class="q"')).toBeLessThan(html.indexOf(">Delegated work</button>"));
  });
});

describe("the lead card fits the first phone screen", () => {
  const css = readFileSync(new URL("../src/ui/styles.css", import.meta.url), "utf8");

  test("a phone rule set drops the tagline, shrinks the page padding and compacts the briefing", () => {
    expect(css).toMatch(/@media \(max-width:600px\)\{[^@]*header>\.tagline\{display:none\}/);
    expect(css).toMatch(/@media \(max-width:600px\)\{[^@]*\.day-brief-why\{display:none\}/);
    expect(css).toMatch(/@media \(max-width:600px\)\{[^@]*\.wrap\{[^}]*padding-block:12px/);
  });

  test("the header marks its tagline so the phone rules can hide it", () => {
    const html = renderToStaticMarkup(<I18nProvider value={createI18n("en")}><Header onSettings={() => {}} /></I18nProvider>);
    expect(html).toContain('<p class="faint tagline">');
  });
});
