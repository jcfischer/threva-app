import { useRef, useState, type PointerEvent } from "react";
import { byPosition, firstSpace, grid, gridError, panelIds, type WallPanelId, type WallRectangle } from "@desk/wall-grid";
import { useI18n } from "../i18n";

interface Drag {
  origin: WallRectangle;
  resize: boolean;
  left: number;
  top: number;
  dx: number;
  dy: number;
  pointer: number;
  lastX?: number;
  lastY?: number;
}

export function LayoutGrid({ rows, change }: { rows: WallRectangle[]; change: (next: WallRectangle[]) => void }) {
  const { t } = useI18n();
  const canvas = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [partial, setPartial] = useState<{ key: string; value: string }>();
  const [preview, show] = useState<WallRectangle>();
  const [selected, select] = useState(rows[0].id);
  const index = Math.max(0, rows.findIndex(p => p.id === selected));
  const current = rows[index];
  const limits = {
    x: { min: 1, max: grid.columns - current.w + 1 },
    y: { min: 1, max: grid.rows - current.h + 1 },
    w: { min: grid.minWidth, max: grid.columns - current.x },
    h: { min: grid.minHeight, max: grid.rows - current.y },
  };
  const [message, announce] = useState("");
  const describe = (p: WallRectangle) => t("layout.position", { ...p, panel: t(`layout.${p.id}`), x: p.x + 1, y: p.y + 1 });
  function apply(next: WallRectangle[] | undefined, focus: WallPanelId) {
    if (!next) { announce(t("layout.full")); return; }
    next.sort(byPosition);
    const issue = gridError(next);
    if (issue) { announce(t(`layout.${issue}`)); return false; }
    const target = next.find(p => p.id === focus) ?? next[0];
    change(next);
    select(target.id);
    announce(describe(target));
    return true;
  }
  const replace = (item: WallRectangle) => rows.map(p => p.id === item.id ? item : p);
  function swap(offset: number) {
    const other = rows[index + offset];
    apply(rows.map(p => p === current ? { ...p, id: other.id } : p === other ? { ...p, id: current.id } : p), current.id);
  }
  function start(event: PointerEvent<HTMLButtonElement>, origin: WallRectangle, resize: boolean) {
    if (event.button !== 0 || !canvas.current || drag.current) return;
    const { width, height } = canvas.current.getBoundingClientRect();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus();
    select(origin.id);
    drag.current = { origin, resize, pointer: event.pointerId, left: event.clientX, top: event.clientY, dx: width / grid.columns, dy: height / grid.rows };
  }
  function cancel() {
    drag.current = null;
    show(undefined);
  }
  function track(event: PointerEvent, finish: boolean) {
    const d = drag.current;
    if (event.pointerId !== d?.pointer) return;
    const dx = Math.round((event.clientX - d.left) / d.dx);
    const dy = Math.round((event.clientY - d.top) / d.dy);
    if (!finish && d.lastX === dx && d.lastY === dy) return;
    d.lastX = dx;
    d.lastY = dy;
    const p = d.origin;
    const next = d.resize ? { ...p, w: p.w + dx, h: p.h + dy } : { ...p, x: p.x + dx, y: p.y + dy };
    if (finish) {
      cancel();
      if (dx || dy) apply(replace(next), p.id);
      else announce(describe(p));
    } else {
      const issue = gridError(replace(next).sort(byPosition));
      show(issue ? undefined : next);
      announce(issue ? t(`layout.${issue}`) : describe(next));
    }
  }
  return <div className="layout-grid-editor" onKeyDown={event => {
    if (event.key === "Escape" && drag.current) {
      event.stopPropagation();
      cancel();
      announce(describe(current));
    }
  }}>
    <div className="layout-controls">
      {panelIds.map(id => {
        const checked = rows.some(p => p.id === id);
        return <label key={id}><input type="checkbox" checked={checked}
          onChange={() => { apply(checked ? rows.filter(p => p.id !== id) : firstSpace(rows, id), checked ? current.id : id); }} />
          {t(`layout.${id}`)}</label>;
      })}
    </div>
    <p>{t("layout.hint")}</p>
    <div ref={canvas} className="layout-canvas" onPointerMove={e => { track(e, false); }}
      onPointerUp={e => { track(e, true); }} onPointerCancel={cancel} onLostPointerCapture={cancel}>
      {rows.map(p => {
        const { x, y, w, h } = preview?.id === p.id ? preview : p;
        return <div key={p.id} className="layout-tile" data-selected={current.id === p.id}
          style={{ gridColumn: `${x + 1} / span ${w}`, gridRow: `${y + 1} / span ${h}` }}>
          <button type="button" aria-pressed={current.id === p.id} onPointerDown={e => { start(e, p, false); }}
            onClick={event => { if (!event.detail) { select(p.id); announce(describe(p)); } }}>{t(`layout.${p.id}`)}</button>
          <button type="button" aria-label={t("layout.resize", { panel: t(`layout.${p.id}`) })}
            onPointerDown={e => { start(e, p, true); }} onClick={e => {
              select(p.id);
              if (!e.detail) e.currentTarget.closest(".layout-grid-editor")?.querySelector<HTMLInputElement>("[data-width]")?.focus();
            }}>↘</button>
        </div>;
      })}
    </div>
    <div className="layout-controls">
      <label>{t("layout.panel")}<select value={current.id} onChange={e => {
        const next = rows[e.currentTarget.selectedIndex];
        select(next.id);
        announce(describe(next));
      }}>{rows.map(row => <option key={row.id} value={row.id}>{t(`layout.${row.id}`)}</option>)}</select></label>
      {(["x", "y", "w", "h"] as const).map(key => {
        const offset = Number(key === "x" || key === "y");
        return <label key={key}>{t(`layout.${key}`)}<input type="number" data-width={key === "w" ? "" : undefined}
          {...limits[key]}
          value={partial?.key === key ? partial.value : current[key] + offset}
          aria-invalid={partial?.key === key || undefined} onBlur={() => { setPartial(undefined); }}
          onKeyDown={event => {
            if (partial?.key === key && (event.key === "Escape" || event.key === "Enter")) {
              event.stopPropagation();
              setPartial(undefined);
              announce(describe(current));
            }
          }} onInput={event => {
            const { value, valueAsNumber } = event.currentTarget;
            const accepted = apply(replace({ ...current, [key]: valueAsNumber - offset }), current.id);
            setPartial(accepted ? undefined : { key, value });
          }} /></label>;
      })}
      <button className="btn" disabled={!index} onClick={() => { swap(-1); }}>{t("layout.earlier")}</button>
      <button className="btn" disabled={index === rows.length - 1} onClick={() => { swap(1); }}>{t("layout.later")}</button>
    </div>
    <p role="status">{message || describe(current)}</p>
  </div>;
}
