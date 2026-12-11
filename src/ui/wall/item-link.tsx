import { useSyncExternalStore, type ReactNode } from "react";
import { safeHref } from "@desk/safe-link";

type Target = { view: "task" | "attention"; id: string } | { view: "meeting"; id: string; at: number };

export function WallLink(props: Target & { children: ReactNode }) {
  const url = new URL(window.location.href);
  url.search = new URLSearchParams({ view: props.view }).toString();
  const params = new URLSearchParams({ key: props.id });
  if (props.view === "meeting") params.set("at", String(props.at));
  url.hash = params.toString();
  return <a className="wall-link" href={safeHref(url.href)} target="_blank" rel="noopener">{props.children}</a>;
}

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => { window.removeEventListener("hashchange", onChange); };
}

export function useWallFragment() {
  return useSyncExternalStore(subscribe, () => window.location.hash.slice(1));
}
