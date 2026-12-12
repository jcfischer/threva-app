import { act } from "react";
import type { Window as HappyWindow } from "happy-dom";
import type { LiveWorkSnapshot } from "@desk/types";
import { createI18n, I18nProvider, type Locale } from "../../src/ui/i18n";
import { Wall } from "../../src/ui/wall/view";
import { mountDom } from "./dom";
import { feed, operational } from "./wall-snapshot";

export function mountLiveWall(initial: LiveWorkSnapshot) {
  const dom = mountDom();
  const url = "http://wall-8790.localhost:8790/";
  (window as unknown as HappyWindow).happyDOM.setURL(url);
  const client = feed();
  function seed(data: LiveWorkSnapshot | null) {
    client.seed({ state: "ready", snapshot: operational(data) });
  }
  async function render(locale: Locale = "en") {
    await act(async () => dom.root.render(<I18nProvider value={createI18n(locale)}><Wall watch={client.watch} /></I18nProvider>));
  }
  async function refresh(data: LiveWorkSnapshot | null) {
    seed(data);
    await act(async () => client.refresh());
  }
  seed(initial);
  return { ...dom, url, seed, render, refresh };
}
