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
export const unionCast = material.href as SafeHref | undefined;
export const carrierCast = { url: material.href } as { url: SafeHref };
export const viaGlobal = () => globalThis.open(material.href);
export const viaLocation = () => { location.assign(material.href); };
export const assignedHref = (anchor: HTMLAnchorElement) => { anchor.href = material.href; };
export const assignedLocation = () => { window.location.href = material.href; };
export const frame = <iframe src={material.href} />;
export const image = <img src={material.href} alt="" />;
export const checkedAssign = (anchor: HTMLAnchorElement) => { if (checked) anchor.href = checked; };
export const submit = <button formAction={material.href}>send</button>;
export const form = <form action={material.href} />;
export const viaSelf = () => self.open(material.href);
export const replaced = () => { location.replace(material.href); };
export const constant2 = { href: checked } as const;
