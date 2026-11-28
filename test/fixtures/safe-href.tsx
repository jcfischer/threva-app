import { constantHref, safeHref, type SafeHref } from "@desk/safe-link";

const material = { href: "javascript:alert(1)" };
const checked = safeHref(material.href);
const repo = constantHref("https://github.com/jcfischer/threva-app");

export const raw = <a href={material.href}>open</a>;
export const opened = () => window.open(material.href, "_blank", "noreferrer");
export const forged: SafeHref = material.href as SafeHref;

export const passed = checked ? <a href={checked}>open</a> : null;
export const maybe = <a href={checked}>open</a>;
export const constant = <a href={repo}>source</a>;
export const literal = <a href="#top">top</a>;
export const reopened = () => checked && window.open(checked, "_blank", "noreferrer");
