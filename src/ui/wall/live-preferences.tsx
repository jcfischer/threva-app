import { createContext, useContext, useState, type ReactNode } from "react";

export const groupings = ["project", "session"] as const;
const levels = ["minimal", "operational", "rich"] as const;

function usePreference<T extends string | null>(name: string, read: (value: string | null) => T, fallback: T) {
  const key = `threva.wall.${name}`;
  const [value, setValue] = useState(() => {
    try {
      return read(window.localStorage.getItem(key));
    } catch {
      return fallback;
    }
  });
  const [saved, setSaved] = useState(true);
  function choose(next: string | null) {
    const preference = read(next);
    setValue(preference);
    try {
      if (preference === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, preference);
      setSaved(true);
    } catch {
      setSaved(false);
    }
  }
  return { value, choose, saved };
}

export function retirePin() {
  try {
    window.localStorage.removeItem("threva.wall.pin");
  } catch {
    return;
  }
}

function usePreferences() {
  const detail = usePreference("detail", value => levels.find(level => level === value) ?? "operational", "minimal");
  const group = usePreference("group", value => groupings.find(grouping => grouping === value) ?? "project", "project");
  return { detail, group, saved: detail.saved && group.saved };
}

const Preferences = createContext<ReturnType<typeof usePreferences> | null>(null);

export function LivePreferences({ children }: { children: ReactNode }) {
  const preferences = usePreferences();
  return <Preferences.Provider value={preferences}>{children}</Preferences.Provider>;
}

export function useLivePreferences() {
  const preferences = useContext(Preferences);
  if (!preferences) throw new Error("LivePreferences is missing");
  return preferences;
}
