import { dateInZone } from "../calendar";
import { validZone, type AttentionRequest } from "@desk/attention";

export function focusCommand(text: string) {
  return /^(?:focus on|fokus auf)\s+(?:work|personal|arbeit|privat)(?: time)?(?:$|\s+(?:until|bis|or|oder)\b)/i.test(text.trim());
}

export function focusRequest(text: string, now: number, timeZone?: string): AttentionRequest | undefined {
  const match = /^(?:focus on|fokus auf)\s+(work|personal|arbeit|privat)(?: time)?\s+(?:until|bis)\s+([01]?\d|2[0-3]):([0-5]\d)\.?$/i.exec(text.trim());
  if (!match || !validZone(timeZone)) return;
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", hour: "2-digit", minute: "2-digit" });
  const end = match[2].padStart(2, "0") + ":" + match[3];
  if (end <= clock.format(now)) return;
  const today = dateInZone(now, timeZone);
  const first = Math.floor(now / 60000) * 60000;
  let until: number | undefined;
  for (let at = first + 60000; at <= first + 86400000; at += 60000) {
    if (clock.format(at) !== end || dateInZone(at, timeZone) !== today) continue;
    if (until !== undefined) return;
    until = at;
  }
  if (!until) return;
  return { phase: /^(work|arbeit)$/i.test(match[1]) ? "work" : "personal", until };
}
