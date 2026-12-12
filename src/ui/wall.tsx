import { watchWall, type WallState } from "@desk/wall";
import { createI18n, pickLocale, type TextKey } from "./i18n";

const { locale, t } = createI18n(pickLocale(navigator.language));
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
  stop = watchWall({}, result => { status.textContent = t(messages[result.state]); });
}
window.addEventListener("pagehide", hide);
window.addEventListener("pageshow", reveal);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hide();
  else reveal();
});
reveal();
