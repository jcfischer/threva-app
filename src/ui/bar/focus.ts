import { dateInZone } from "../calendar";
import { validZone, type AttentionRequest } from "@desk/attention";

function prefix(text: string) {
  return /^(?:focus on|fokus auf)\s+(?:(work|arbeit)|personal|privat)(?: time)?(?=$|\s+(?:until|bis|or|oder)\b)(.*)$/is.exec(text.trim());
}

export function focusCommand(text: string) {
  return !!prefix(text);
}

export function focusRequest(text: string, now: number, timeZone?: string): AttentionRequest | undefined {
  const command = prefix(text);
  if (!command) return;
  const match = /^\s+(?:until|bis)\s+([01]?\d|2[0-3]):([0-5]\d)\.?$/i.exec(command[2]);
  if (!match || !validZone(timeZone)) return;
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", hour: "2-digit", minute: "2-digit" });
  const end = match[1].padStart(2, "0") + ":" + match[2];
  if (end <= clock.format(now)) return;
  const today = dateInZone(now, timeZone);
  const target = Date.parse(today + "T" + end + ":00Z");
  const day = 86400000;
  const candidates = new Set<number>();
  for (const sample of [target - day, target, target + day]) {
    const wall = Date.parse(dateInZone(sample, timeZone) + "T" + clock.format(sample) + ":00Z");
    const at = target + sample - wall;
    if (clock.format(at) === end && dateInZone(at, timeZone) === today) candidates.add(at);
  }
  const [until] = candidates;
  if (candidates.size !== 1 || until <= now || until - now > day) return;
  return { phase: command[1] ? "work" : "personal", until };
}
