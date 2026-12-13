import { createRoot } from "react-dom/client";
import { Portfolio } from "../src/ui/settings/portfolio";
import { createI18n, I18nProvider, pickLocale } from "../src/ui/i18n";

createRoot(document.body).render(<I18nProvider value={createI18n(pickLocale(navigator.language))}><Portfolio workspace /></I18nProvider>);
