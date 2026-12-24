import { useState, type ReactNode } from "react";
import { AlertTriangle, Database, Inbox, Loader2 } from "lucide-react";
import type { Threshold, Tone } from "../../api/types";
import { isOver } from "../../lib/status";
import { num } from "../../lib/format";

export function Panel({ title, sub, actions, source, footer, children, className = "", bodyClass = "", flush, scroll, style }: {
  title: ReactNode; sub?: ReactNode; actions?: ReactNode; source?: ReactNode; footer?: ReactNode; children?: ReactNode;
  className?: string; bodyClass?: string; flush?: boolean; scroll?: boolean; style?: React.CSSProperties;
}) {
  return (
    <section className={`panel ${className}`} style={style}>
      <header className="panel-h">
        <h2>{title}</h2>
        {sub && <span className="sub">{sub}</span>}
        {(actions || source) && <div className="act">{actions}{source}</div>}
      </header>
      <div className={`panel-b ${flush ? "flush" : ""} ${scroll ? "scroll" : ""} ${bodyClass}`}>{children}</div>
      {footer && <footer className="panel-f">{footer}</footer>}
    </section>
  );
}

/** 값의 출처 표시. mock 이면 DEMO 배지로 바꿔 실측과 구분한다. */
export function Source({ children, mock }: { children: ReactNode; mock?: boolean }) {
  if (mock) return <DemoBadge />;
  return <span className="source"><Database size={12} strokeWidth={1.8} />{children}</span>;
}
export const DemoBadge = ({ text = "DEMO · 모의 데이터" }: { text?: string }) => <span className="demo-badge" title="실제로 재현·측정하지 않은 예시 값입니다">{text}</span>;

export const Dot = ({ tone = "neutral", title }: { tone?: Tone | "off"; title?: string }) => <span className={`dot ${tone}`} title={title} />;
export const Tag = ({ tone = "neutral", children, title }: { tone?: Tone; children: ReactNode; title?: string }) => <span className={`tag ${tone}`} title={title}>{children}</span>;
export const Lbl = ({ k, v, mode = "" }: { k: string; v?: string | null; mode?: "" | "add" | "del" | "chg" }) => <span className={`lbl ${mode}`}><i>{k}</i><b>{v ?? ""}</b></span>;

export function Kpi({ label, value, unit, sub, tone, icon }: { label: string; value: ReactNode; unit?: string; sub?: ReactNode; tone?: "warn" | "bad" | ""; icon?: ReactNode }) {
  return (
    <div className={`kpi ${tone || ""}`}>
      <div className="kpi-l">{icon}{label}</div>
      <div className="kpi-v"><b>{value}</b>{unit && <span>{unit}</span>}</div>
      {sub && <div className="kpi-s">{sub}</div>}
    </div>
  );
}

export function Meter({ value, max = 100, threshold, unit = "%", stale, width }: { value: number | null | undefined; max?: number; threshold?: Threshold | null; unit?: string; stale?: boolean; width?: number }) {
  const v = value == null ? 0 : Math.max(0, Math.min(max, value));
  const over = isOver(value, threshold);
  const cls = stale ? "stale" : over ? (threshold?.severity === "critical" ? "bad" : "warn") : "";
  return (
    <div className="meter" style={width ? { width } : undefined}>
      <div className="tr">
        <div className={`fi ${cls}`} style={{ width: `${(v / max) * 100}%` }} />
        {threshold && <div className="tk" style={{ left: `calc(${(threshold.value / max) * 100}% - 1px)` }} title={`임계치 ${threshold.op} ${threshold.value}${unit}`} />}
      </div>
      <span className="v">{value == null ? "—" : `${num(value)}`}<span className="unit">{value == null ? "" : unit}</span></span>
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void }) {
  return <div className="seg">{options.map(([k, t]) => <button key={k} className={k === value ? "on" : ""} onClick={() => onChange(k)}>{t}</button>)}</div>;
}

export function Tabs<T extends string>({ value, items, onChange }: { value: T; items: [T, ReactNode, (number | null)?][]; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {items.map(([k, t, n]) => (
        <button key={k} role="tab" aria-selected={k === value} className={k === value ? "on" : ""} onClick={() => onChange(k)}>
          {t}{n != null && <span className="n">{n}</span>}
        </button>
      ))}
    </div>
  );
}

export function Empty({ title = "표시할 데이터가 없습니다", children }: { title?: string; children?: ReactNode }) {
  return <div className="state"><Inbox size={20} strokeWidth={1.6} /><b>{title}</b>{children}</div>;
}
export function ErrorState({ title = "데이터를 불러오지 못했습니다", detail }: { title?: string; detail?: string | null }) {
  return <div className="state error"><AlertTriangle size={20} strokeWidth={1.8} /><b>{title}</b>{detail && <span className="mono">{detail}</span>}</div>;
}
export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }} aria-busy>
      {Array.from({ length: rows }).map((_, i) => <div key={i} className="skel" style={{ height: 14, width: `${90 - i * 12}%` }} />)}
    </div>
  );
}
export const Spinner = () => <Loader2 size={14} className="spin" />;

/** 로딩·오류·빈 상태를 한 곳에서 처리 */
export function Async<T>({ data, error, loading, empty, children, rows }: { data: T | null; error: string | null; loading: boolean; empty?: (d: T) => boolean; children: (d: T) => ReactNode; rows?: number }) {
  if (data == null) return error ? <ErrorState detail={error} /> : loading ? <Loading rows={rows} /> : <Empty />;
  if (empty && empty(data)) return <Empty />;
  return <>{error && <div className="banner warn" style={{ margin: 12 }}><AlertTriangle size={14} />갱신 실패 — 이전 값을 표시 중: {error}</div>}{children(data)}</>;
}

export interface Col<T> { key: string; head: ReactNode; render: (r: T) => ReactNode; align?: "r" | "c"; width?: number | string; sort?: (r: T) => string | number; className?: string }
export function DataTable<T>({ cols, rows, rowKey, onRow, selected, empty = "표시할 항목이 없습니다", dense, rowClass }: {
  cols: Col<T>[]; rows: T[]; rowKey: (r: T) => string; onRow?: (r: T) => void; selected?: string | null; empty?: string; dense?: boolean; rowClass?: (r: T) => string;
}) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [desc, setDesc] = useState(false);
  const col = cols.find((c) => c.key === sortKey);
  const sorted = col?.sort ? [...rows].sort((a, b) => { const x = col.sort!(a), y = col.sort!(b); return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1); }) : rows;
  return (
    <table className={`tbl ${dense ? "dense" : ""}`}>
      <thead><tr>{cols.map((c) => (
        <th key={c.key} className={`${c.align || ""} ${c.className || ""}`} style={{ width: c.width, cursor: c.sort ? "pointer" : undefined }}
          onClick={c.sort ? () => { if (sortKey === c.key) setDesc(!desc); else { setSortKey(c.key); setDesc(false); } } : undefined}>
          {c.head}{sortKey === c.key ? (desc ? " ↓" : " ↑") : ""}
        </th>))}</tr></thead>
      <tbody>
        {sorted.length === 0 && <tr><td colSpan={cols.length}><Empty title={empty} /></td></tr>}
        {sorted.map((r) => {
          const k = rowKey(r);
          return (
            <tr key={k} className={`${onRow ? "click" : ""} ${selected === k ? "is-sel" : ""} ${rowClass ? rowClass(r) : ""}`} onClick={onRow ? () => onRow(r) : undefined}>
              {cols.map((c) => <td key={c.key} className={`${c.align || ""} ${c.className || ""}`}>{c.render(r)}</td>)}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function Diff({ lines, maxHeight }: { lines: ({ kind: string; text: string } | string)[]; maxHeight?: number }) {
  const items = lines.map((l) => {
    if (typeof l !== "string") return l;
    if (l.startsWith("+++") || l.startsWith("---")) return { kind: "file", text: l };
    if (l.startsWith("@@")) return { kind: "hunk", text: l };
    if (l.startsWith("+")) return { kind: "add", text: l };
    if (l.startsWith("-")) return { kind: "del", text: l };
    return { kind: "ctx", text: l };
  });
  let o = 0, n = 0;
  const out = items.map((it, i) => {
    let no: number | "" = "";
    if (it.kind === "hunk") { const m = /@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(it.text); if (m) { o = +m[1]; n = +m[2]; } }
    else if (it.kind === "add") no = n++;
    else if (it.kind === "del") no = o++;
    else if (it.kind === "ctx") { no = n; o++; n++; }
    return <div key={i} className={`l ${it.kind}`}><span className="no">{no}</span><span className="tx">{it.text || " "}</span></div>;
  });
  return <div className="diff" style={maxHeight ? { maxHeight } : undefined}>{out.length ? out : <Empty title="차이 없음" />}</div>;
}
