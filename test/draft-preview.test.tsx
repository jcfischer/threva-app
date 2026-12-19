import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { DraftPreview } from "../src/ui/conversation/draft-preview";

function preview(withheld?: string[]) {
  return renderToStaticMarkup(<I18nProvider value={createI18n("en")}>
    <DraftPreview result={{ kind: "draft", reopened: true,
      fields: [{ pointer: "/title", label: "Headline" }, { pointer: "/secret", label: "Hidden" }, { pointer: "/old", label: "Cleared" }],
      view: { withheld, status: "needs-input", outdated: ["conversation-changed"], draft: {
        draftId: "one", conversationId: "c", entryId: "e", connectionId: "south", capabilityId: "demo",
        fields: {
          "/title": { presence: "present", value: "<img>Workshop" },
          "/secret": { presence: "present", value: { detail: "private" } },
          "/old": { presence: "absent", value: "removed" },
          "/extra": { presence: "present", value: "undeclared" },
        },
      } },
    }} />
  </I18nProvider>);
}

test("the reopened draft displays declared, permitted values as plain text and flags stale context", () => {
  const html = preview(["/secret/detail"]);
  expect(html).toContain("Headline");
  expect(html).toContain("&lt;img&gt;Workshop");
  expect(html).toContain("Some fields are unavailable");
  expect(html).toContain("context has changed");
  expect(html).toContain("needs more information");
  expect(html).not.toMatch(/private|Hidden|removed|undeclared|<img>/);
});

test("no draft values are shown without a disclosure list", () => {
  const html = preview();
  expect(html).toContain("context has changed");
  expect(html).toContain("needs more information");
  expect(html).not.toMatch(/Workshop|private|removed|undeclared/);
});
