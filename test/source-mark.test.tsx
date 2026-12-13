import { expect, test } from "bun:test";
import { act } from "react";
import { SourceLink, SourceMark, sourceName, type External } from "../src/ui/source-mark";
import { mountDom } from "./fixtures/dom";

const URL = "https://app.tana.inc/?nodeid=tanaNode1";

async function rendered(external: External) {
  const dom = mountDom();
  try {
    await act(async () => dom.root.render(<><SourceMark external={external} /><SourceLink external={external} /></>));
    return {
      pill: dom.container.querySelector(".source-mark")?.textContent ?? null,
      link: dom.container.querySelector("a")?.textContent ?? null,
    };
  } finally {
    await dom.cleanup();
  }
}

for (const [source, name] of [["tana-todos", "Tana"], ["tana", "Tana"], ["github", "Github"], ["constructor", "Constructor"]] as const) {
  test(`a row from ${source} is named ${name} on its pill, its link and its hints`, async () => {
    expect(await rendered({ source, url: URL })).toEqual({ pill: name, link: `Open in ${name}` });
    expect(sourceName({ source, url: URL })).toBe(name);
  });
}

test("a row with an empty source id has no pill and keeps a link that names no source", async () => {
  expect(await rendered({ source: "", url: URL })).toEqual({ pill: null, link: "Open source" });
});
