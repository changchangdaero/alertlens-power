import { dur, hm, mdTime } from "../../lib/format";
import { SERIES } from "../../lib/status";
import { Empty } from "../ui";

interface Rec { ts: number; receiver: string; status: string; groupLabels: Record<string, string>; alerts: Record<string, string>[] }

/** webhook 수신 기록을 수신처 × 알림 묶음별 구간(firing 수신 ~ resolved 수신)으로 그린다. */
export function DeliveryLanes({ records, start, end, receivers }: { records: Rec[]; start: number; end: number; receivers: string[] }) {
  const lanes = new Map<string, { receiver: string; segs: [number, number, boolean, number][]; open: Rec | null; ticks: Rec[] }>();
  for (const r of records) {
    const gl = r.groupLabels || {};
    const key = `${r.receiver} · ${gl.alertname || "?"}${"site" in gl ? ` · site=${gl.site || "∅"}` : " · site 없음"}`;
    if (!lanes.has(key)) lanes.set(key, { receiver: r.receiver, segs: [], open: null, ticks: [] });
    const L = lanes.get(key)!;
    if (r.ts == null) continue;
    L.ticks.push(r);
    if (r.status === "firing") { if (!L.open) L.open = r; }
    else if (r.status === "resolved" && L.open) { L.segs.push([L.open.ts, r.ts, false, L.open.alerts.length]); L.open = null; }
  }
  for (const L of lanes.values()) if (L.open) L.segs.push([L.open.ts, end, true, L.open.alerts.length]);
  const span = end - start;
  const pct = (t: number) => Math.max(0, Math.min(100, ((t - start) / span) * 100));
  const color = (r: string) => SERIES[Math.max(0, receivers.indexOf(r)) % SERIES.length];
  const rows = [...lanes.entries()].filter(([, L]) => L.segs.some(([, b]) => b >= start) || L.ticks.some((t) => t.ts >= start)).sort(([a], [b]) => a.localeCompare(b));
  if (!rows.length) return <Empty title="조회 구간에 webhook 수신 기록이 없습니다">기간을 넓혀 보세요</Empty>;
  return (
    <div style={{ fontSize: 12 }}>
      <div style={{ display: "grid", gridTemplateColumns: "300px 1fr", alignItems: "end", height: 22, borderBottom: "1px solid var(--border)" }}>
        <span className="note" style={{ fontSize: 11 }}>수신처 · 알림 묶음</span>
        <div style={{ position: "relative", height: 22 }}>
          {Array.from({ length: 7 }, (_, i) => <span key={i} className="mono" style={{ position: "absolute", left: `${(i / 6) * 100}%`, bottom: 4, transform: i === 6 ? "translateX(-100%)" : i ? "translateX(-50%)" : "", fontSize: 11, color: "var(--text-2)" }}>{hm(start + (span * i) / 6)}</span>)}
        </div>
      </div>
      {rows.map(([key, L]) => (
        <div key={key} style={{ display: "grid", gridTemplateColumns: "300px 1fr", alignItems: "center", height: 30, borderBottom: "1px solid var(--grid-line)" }}>
          <span className="mono ellip" style={{ fontSize: 11.5, color: "var(--text-2)", paddingRight: 10 }} title={key}>{key}</span>
          <div style={{ position: "relative", height: 30 }}>
            {L.segs.filter(([, b]) => b >= start).map(([a, b, open, n], i) => (
              <div key={i} title={`${key}\n${mdTime(a)} ~ ${open ? "진행 중" : mdTime(b)} (${dur(Math.min(b, end) - a)}) · 경보 ${n}건`}
                style={{ position: "absolute", top: 9, height: 12, left: `${pct(a)}%`, width: `${Math.max(0.3, pct(Math.min(b, end)) - pct(Math.max(a, start)))}%`, background: color(L.receiver), opacity: 0.85, borderRadius: 2 }} />
            ))}
            {L.ticks.filter((t) => t.ts >= start).map((t, i) => (
              <div key={`t${i}`} title={`${mdTime(t.ts)} ${t.status === "resolved" ? "해제" : "발생"} 알림 · 경보 ${t.alerts.length}건`}
                style={{ position: "absolute", top: 5, height: 20, width: 2, left: `${pct(t.ts)}%`, background: t.status === "resolved" ? "var(--ok)" : "var(--text)" }} />
            ))}
          </div>
        </div>
      ))}
      <div className="hs note" style={{ marginTop: 8, fontSize: 11, gap: 14 }}>
        <span className="hs"><span style={{ width: 2, height: 12, background: "var(--text)" }} />발생 알림 수신</span>
        <span className="hs"><span style={{ width: 2, height: 12, background: "var(--ok)" }} />해제 알림 수신</span>
        <span>막대: 발생 알림 ~ 해제 알림 사이 (해제 전이면 현재까지)</span>
      </div>
    </div>
  );
}
