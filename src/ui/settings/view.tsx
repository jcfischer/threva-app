import { Portfolio } from "./portfolio";
import { DisplaySettings } from "./displays";
import { useEffect, useId, useRef, useState } from "react";
import type { DeskClient, Result } from "@desk/client";
import type { CalendarChange, DeskCalendar, SenderRow } from "@desk/types";
import { useI18n, type TextKey } from "../i18n";
import { InterruptionsSection } from "./interruptions";

type SenderList = "vips" | "unimportant";
type Rows<K extends SenderList> = Record<K, SenderRow[]>;

interface SenderCalls<K extends SenderList> {
  read: () => Promise<Result<Rows<K>>>;
  add: (address: string, label: string | null) => Promise<Result<Rows<K>>>;
  remove: (address: string) => Promise<Result<Rows<K>>>;
}

const SENDER_TEXT: Record<SenderList, { title: TextKey; sub: TextKey }> = {
  vips: { title: "settings.vips", sub: "settings.vips.sub" },
  unimportant: { title: "settings.unimportant", sub: "settings.unimportant.sub" },
};

function useFailure() {
  const { t } = useI18n();
  return (result: { message: string | null }) => result.message ?? t("error.network");
}

function useRead<T>(read: () => Promise<Result<T>>, take: (data: T) => void) {
  const failure = useFailure();
  const [error, setError] = useState<string | null>(null);
  const latest = useRef({ read, take, failure });
  latest.current = { read, take, failure };
  useEffect(() => {
    let live = true;
    void latest.current.read().then((result) => {
      if (!live) return;
      if (result.ok) latest.current.take(result.data);
      else setError(latest.current.failure(result));
    });
    return () => { live = false; };
  }, []);
  return error;
}

function SenderSection<K extends SenderList>({ list, calls, onChange }: { list: K; calls: SenderCalls<K>; onChange: () => void }) {
  const { t } = useI18n();
  const failure = useFailure();
  const heading = useId();
  const [rows, setRows] = useState<SenderRow[] | null>(null);
  const [address, setAddress] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const readError = useRead(calls.read, (data) => { setRows(data[list]); });
  const run = async (write: () => Promise<Result<Rows<K>>>, done?: () => void) => {
    setBusy(true);
    const result = await write();
    setBusy(false);
    if (!result.ok) { setError(failure(result)); return; }
    setRows(result.data[list]);
    setError(null);
    done?.();
    onChange();
  };
  const add = () => {
    const typed = address.trim();
    if (!typed || busy) return;
    void run(() => calls.add(typed, label.trim() || null), () => { setAddress(""); setLabel(""); });
  };
  return (
    <section className="settings-section" aria-labelledby={heading}>
      <h2 id={heading}>{t(SENDER_TEXT[list].title)}</h2>
      <p className="faint">{t(SENDER_TEXT[list].sub)}</p>
      {rows === null
        ? <p className="faint" role={readError ? "alert" : undefined}>{readError ?? t("settings.loading")}</p>
        : <>
          {rows.length === 0
            ? <p className="faint">{t("settings.sender.empty")}</p>
            : <ul className="settings-list">
              {rows.map((row) => (
                <li key={row.address}>
                  <span>{row.label ?? row.address}{row.label && <small>{row.address}</small>}</span>
                  <button type="button" className="btn quiet" aria-label={t("settings.sender.remove", { address: row.address })} disabled={busy}
                    onClick={() => { void run(() => calls.remove(row.address)); }}>{t("settings.sender.removeShort")}</button>
                </li>
              ))}
            </ul>}
          <form className="settings-add" onSubmit={(event) => { event.preventDefault(); add(); }}>
            <label>{t("settings.sender.address")}<input type="text" value={address} disabled={busy} onInput={(event) => { setAddress(event.currentTarget.value); }} /></label>
            <label>{t("settings.sender.label")}<input type="text" value={label} disabled={busy} onInput={(event) => { setLabel(event.currentTarget.value); }} /></label>
            <button type="submit" className="btn pri" disabled={busy || !address.trim()}>{t("settings.sender.add")}</button>
          </form>
          {error && <p className="settings-error" role="alert">{error}</p>}
        </>}
    </section>
  );
}

function ColorInput({ label, value, disabled, onPick }: { label: string; value: string; disabled: boolean; onPick: (color: string) => void }) {
  const field = useRef<HTMLInputElement>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  useEffect(() => {
    const input = field.current;
    if (!input) return;
    const changed = () => { if (input.value.toLowerCase() !== value.toLowerCase()) pick.current(input.value); };
    input.addEventListener("change", changed);
    return () => { input.removeEventListener("change", changed); };
  }, [value]);
  return <input ref={field} key={value} type="color" aria-label={label} defaultValue={value} disabled={disabled} />;
}

const identity = (row: DeskCalendar) => ({ source: row.source, name: row.name, ...(row.calendarId ? { calendarId: row.calendarId } : {}) });

function CalendarSection({ client, onChange }: { client: DeskClient; onChange: () => void }) {
  const { t } = useI18n();
  const failure = useFailure();
  const heading = useId();
  const [rows, setRows] = useState<DeskCalendar[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const readError = useRead(() => client.settings.calendars(), (data) => { setRows(data.calendars); });
  const change = async (next: CalendarChange) => {
    setBusy(true);
    const result = await client.settings.changeCalendar(next);
    setBusy(false);
    if (!result.ok) { setError(failure(result)); return; }
    setRows(result.data.calendars);
    setError(null);
    onChange();
  };
  return (
    <section className="settings-section" aria-labelledby={heading}>
      <h2 id={heading}>{t("settings.calendars")}</h2>
      <p className="faint">{t("settings.calendars.sub")}</p>
      {rows === null
        ? <p className="faint" role={readError ? "alert" : undefined}>{readError ?? t("settings.loading")}</p>
        : rows.length === 0
          ? <p className="faint">{t("settings.calendars.empty")}</p>
          : <ul className="settings-list">
            {rows.map((row) => {
              const vars = { name: row.name, source: row.source };
              return (
                <li key={JSON.stringify([row.source, row.calendarId ?? null, row.name])}>
                  <label className="settings-calendar">
                    <input type="checkbox" aria-label={t("settings.calendars.show", vars)} checked={row.enabled} disabled={busy}
                      onChange={(event) => { void change({ ...identity(row), enabled: event.target.checked }); }} />
                    <span>{row.name}<small>{row.source}</small></span>
                  </label>
                  <ColorInput label={t("settings.calendars.color", vars)} value={row.color} disabled={busy} onPick={(color) => { void change({ ...identity(row), color }); }} />
                </li>
              );
            })}
          </ul>}
      {error && <p className="settings-error" role="alert">{error}</p>}
    </section>
  );
}

export function SettingsView({ client, onChange }: { client: DeskClient; onChange: () => void }) {
  const s = client.settings;
  const [vipEdits, setVipEdits] = useState(0);
  return (
    <div className="settings">
      <SenderSection list="vips" calls={{ read: () => s.vips(), add: (address, label) => s.addVip(address, label), remove: (address) => s.removeVip(address) }}
        onChange={() => { setVipEdits((n) => n + 1); onChange(); }} />
      <SenderSection list="unimportant" calls={{ read: () => s.unimportant(), add: (address, label) => s.addUnimportant(address, label), remove: (address) => s.removeUnimportant(address) }} onChange={onChange} />
      <CalendarSection client={client} onChange={onChange} />
      <Portfolio />
      <InterruptionsSection key={vipEdits} client={client} onChange={onChange} />
      <DisplaySettings />
    </div>
  );
}

export function SettingsScreen({ client, onChange, onBack }: { client: DeskClient; onChange: () => void; onBack: () => void }) {
  const { t } = useI18n();
  return (
    <div className="settings-screen">
      <div className="desk-bar"><button type="button" className="btn quiet" onClick={onBack}>{t("settings.back")}</button></div>
      <h1>{t("menu.settings")}</h1>
      <SettingsView client={client} onChange={onChange} />
    </div>
  );
}
