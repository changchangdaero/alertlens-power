import { useEffect, useMemo, useRef, useState } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { hm, num, time } from "../../lib/format";
import type { Threshold } from "../../api/types";
import { COLORS, SERIES, isOver } from "../../lib/status";

export interface TSeries { name: string; values: [number, number][]; color?: string; dash?: boolean; width?: number; threshold?: Threshold | null }
export interface TThreshold extends Threshold { label?: string }

const kst = (ts: number) => uPlot.tzDate(new Date(ts * 1000), "Asia/Seoul");
const AX = { stroke: "#93a2b5", grid: { stroke: "#1d2735", width: 1 }, ticks: { stroke: "#293444", width: 1, size: 4 }, font: "11px Inter, Pretendard, sans-serif" };

function align(series: TSeries[]) {
  const set = new Set<number>();
  for (const s of series) for (const [t] of s.values) set.add(t);
  const xs = [...set].sort((a, b) => a - b);
  const idx = new Map(xs.map((t, i) => [t, i]));
  return [xs, ...series.map((s) => { const a = new Array(xs.length).fill(null); for (const [t, v] of s.values) a[idx.get(t)!] = v; return a; })] as uPlot.AlignedData;
}

/**
 * 시계열 차트. 임계치(점선)와 설정 변경 시각(세로 점선)을 함께 그린다.
 * legend="table" 이면 현재·최대(최소) 값을 표로, "inline" 이면 한 줄로 표시한다.
 */
export function TimeSeries({ series, unit = "", height = 180, yMin = 0, yMax, xMin, xMax, thresholds = [], annotations = [], legend = "inline", stat = "max", decimals = 1, unitLabel }: {
  series: TSeries[]; unit?: string; height?: number; yMin?: number; yMax?: number; xMin?: number; xMax?: number;
  thresholds?: TThreshold[]; annotations?: { ts: number; text?: string }[]; legend?: "inline" | "table" | "none"; stat?: "max" | "min"; decimals?: number; unitLabel?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const colored = useMemo(() => series.map((s, i) => ({ ...s, color: s.color || SERIES[i % SERIES.length] })), [series]);
  const data = useMemo(() => align(colored), [colored]);
  const lastX = data[0].length ? (data[0][data[0].length - 1] as number) : 0;

  useEffect(() => {
    if (!host.current) return;
    const el = host.current;
    const fmt = (v: number) => num(v, decimals);
    const opts: uPlot.Options = {
      width: Math.max(200, el.clientWidth), height, tzDate: kst, padding: [8, 12, 0, 0],
      legend: { show: false },
      cursor: { y: false, points: { size: 6, width: 1.5 }, drag: { x: false, y: false } },
      scales: {
        x: { time: true, range: (_u, mn, mx) => [xMin ?? mn, xMax ?? mx] },
        y: { range: (_u, mn, mx) => [yMin ?? Math.min(0, mn), yMax ?? (mx <= 0 ? 1 : mx * 1.12)] },
      },
      axes: [
        { ...AX, values: (_u, s) => s.map((v) => hm(v)), space: 64 },
        { ...AX, size: 50, space: 28, values: (_u, s) => s.map((v) => `${v}${unit}`), label: unitLabel, labelSize: unitLabel ? 14 : 0, labelFont: "11px Inter, Pretendard" },
      ],
      series: [{}, ...colored.map((s, i) => ({
        label: s.name, stroke: s.color, width: s.width ?? 1.5, dash: s.dash ? [4, 4] : undefined,
        spanGaps: false, points: { show: false }, show: !hidden.has(i),
      }))],
      hooks: {
        draw: [(u) => {
          const { ctx } = u; const { left, top, width, height: hh } = u.bbox; const dpr = devicePixelRatio;
          ctx.save();
          for (const t of thresholds) {
            const y = Math.round(u.valToPos(t.value, "y", true)) + 0.5;
            if (y < top || y > top + hh) continue;
            const c = t.severity === "critical" ? COLORS.bad : COLORS.warn;
            ctx.strokeStyle = c; ctx.globalAlpha = 0.8; ctx.lineWidth = dpr; ctx.setLineDash([5 * dpr, 4 * dpr]);
            ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + width, y); ctx.stroke(); ctx.setLineDash([]);
            if (t.label) { ctx.globalAlpha = 1; ctx.fillStyle = c; ctx.font = `${11 * dpr}px Inter, Pretendard`; ctx.textAlign = "right"; ctx.fillText(t.label, left + width - 4 * dpr, y - 4 * dpr); }
          }
          ctx.globalAlpha = 1;
          for (const a of annotations) {
            if (a.ts < u.scales.x.min! || a.ts > u.scales.x.max!) continue;
            const x = Math.round(u.valToPos(a.ts, "x", true)) + 0.5;
            ctx.strokeStyle = "#8a9bb3"; ctx.lineWidth = dpr; ctx.setLineDash([2 * dpr, 3 * dpr]);
            ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top + hh); ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = "#8a9bb3"; ctx.font = `${10.5 * dpr}px Inter, Pretendard`; ctx.textAlign = "left";
            ctx.fillText("설정 변경", x + 4 * dpr, top + 11 * dpr);
          }
          ctx.restore();
        }],
        setCursor: [(u) => {
          const t = tip.current; if (!t) return;
          const { idx, left, top } = u.cursor;
          if (idx == null || left == null || left < 0) { t.style.display = "none"; return; }
          const rows: string[] = [];
          u.series.forEach((s, i) => {
            if (!i || !s.show) return;
            const v = u.data[i][idx] as number | null;
            if (v == null) return;
            const c = colored[i - 1].color;
            rows.push(`<div class="r"><span style="width:10px;height:2px;background:${c};display:inline-block"></span>${s.label}<b>${fmt(v)}${unit}</b></div>`);
          });
          if (!rows.length) { t.style.display = "none"; return; }
          t.innerHTML = `<div class="t">${time(u.data[0][idx])} KST</div>${rows.join("")}`;
          t.style.display = "block";
          const w = t.offsetWidth, pw = u.over.clientWidth;
          t.style.left = `${(left + 14 + w > pw ? left - w - 10 : left + 14) + u.over.offsetLeft}px`;
          t.style.top = `${Math.max(0, (top ?? 0) - 10) + u.over.offsetTop}px`;
        }],
      },
    };
    const u = new uPlot(opts, data, el);
    plot.current = u;
    const ro = new ResizeObserver(() => u.setSize({ width: Math.max(200, el.clientWidth), height }));
    ro.observe(el);
    return () => { ro.disconnect(); u.destroy(); plot.current = null; };
  }, [data, height, unit, yMin, yMax, xMin, xMax, JSON.stringify(thresholds), JSON.stringify(annotations), hidden, decimals]);

  const toggle = (i: number) => setHidden((h) => { const n = new Set(h); n.has(i) ? n.delete(i) : n.add(i); return n; });
  const stats = colored.map((s) => {
    const vals = s.values.map((p) => p[1]).filter((v) => v != null);
    const last = s.values.length ? s.values[s.values.length - 1] : null;
    const ended = last ? last[0] < lastX - 120 : true;
    return { cur: ended ? null : last?.[1] ?? null, ext: vals.length ? (stat === "min" ? Math.min(...vals) : Math.max(...vals)) : null, ended };
  });
  const hot = (v: number | null, s: TSeries) => {
    const t = s.threshold || thresholds[0];
    return v != null && t && isOver(v, t) ? (t.severity === "critical" ? "crit" : "hot") : "";
  };

  return (
    <div>
      <div className="chart" ref={host}><div className="tip" ref={tip} /></div>
      {legend === "inline" && (
        <div className="lg">
          {colored.map((s, i) => (
            <span key={s.name + i} className={`it ${hidden.has(i) ? "off" : ""}`} onClick={() => toggle(i)} title="클릭하여 표시/숨김">
              <span className={`sw ${s.dash ? "dash" : ""}`} style={{ background: s.dash ? undefined : s.color, color: s.color }} />
              {s.name}
              <span className={`val ${hot(stats[i].cur, s)}`}>{stats[i].ended ? "수집 종료" : `${num(stats[i].cur, decimals)}${unit}`}</span>
            </span>
          ))}
        </div>
      )}
      {legend === "table" && (
        <table className="lgt">
          <thead><tr><th>계열</th><th>현재</th><th>{stat === "min" ? "구간 최소" : "구간 최대"}</th></tr></thead>
          <tbody>
            {colored.map((s, i) => (
              <tr key={s.name + i} className={hidden.has(i) ? "off" : ""}>
                <td onClick={() => toggle(i)}><span className="sw" style={{ display: "inline-block", width: 12, height: 2, background: s.color, marginRight: 8, verticalAlign: "middle" }} />{s.name}</td>
                <td className={hot(stats[i].cur, s)}>{stats[i].ended ? "수집 종료" : `${num(stats[i].cur, decimals)}${unit}`}</td>
                <td className={hot(stats[i].ext, s)}>{num(stats[i].ext, decimals)}{unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
