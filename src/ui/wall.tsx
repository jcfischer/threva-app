import { watchWall, type WallState } from "@desk/wall";
import { createRoot } from "react-dom/client";
import { PairDisplay } from "./wall/pair";
import { I18nProvider, createI18n, pickLocale, type TextKey } from "./i18n";

const i18n = createI18n(pickLocale(navigator.language));
const { locale, t } = i18n;
const pair = document.getElementById("pair");
if (!pair) throw new Error("Missing pairing area");
const root = createRoot(pair);
document.documentElement.lang = locale;
const title = document.getElementById("title");
const status = document.getElementById("status");
if (!title || !status) throw new Error("Missing Wall status");
title.textContent = t("wall.title");

const messages = {
  checking: "wall.connection.checking",
  upgrade: "wall.connection.upgrade",
  ready: "wall.connection.ready",
  denied: "wall.connection.denied",
  hidden: "wall.privacy.hidden",
  unavailable: "wall.connection.failed",
} satisfies Record<WallState["state"], TextKey>;

let stop: (() => void) | undefined;
function hide() {
  stop?.();
  stop = undefined;
}
function reveal() {
  if (document.hidden || stop || !status) return;
  stop = watchWall({}, result => {
    status.textContent = t(messages[result.state]);
    root.render(["ready", "denied", "unavailable"].includes(result.state)
      ? <I18nProvider value={i18n}><PairDisplay onPaired={() => { hide(); reveal(); }} /></I18nProvider>
      : null);
  });
}
window.addEventListener("pagehide", hide);
window.addEventListener("pageshow", reveal);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hide();
  else reveal();
});
reveal();
