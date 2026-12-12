import { createRoot } from "react-dom/client";
import { I18nProvider, createI18n, pickLocale } from "./i18n";
import { Wall } from "./wall/view";
import { retirePin } from "./wall/live-preferences";

const i18n = createI18n(pickLocale(navigator.language));
const root = document.getElementById("root");
if (!root) throw new Error("Missing Wall root");
document.documentElement.lang = i18n.locale;
document.title = i18n.t("wall.title");
retirePin();
createRoot(root).render(<I18nProvider value={i18n}><Wall /></I18nProvider>);
