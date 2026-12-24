import { useEffect, useRef } from "react";
import { hm, num, time } from "../../lib/format";

// 부하율 색 척도: 낮음(어두운 청회) → 적정(녹) → 주의(황) → 초과(적). 채도는 낮게 유지한다.
const STOPS: [number, [number, number, number]][] = [[0, [30, 44, 60]], [50, [44, 92, 86]], [75, [53, 150, 112]], [85, [196, 160, 78]], [95, [204, 104, 92]], [110, [170, 70, 80]]];
export function loadColor(v: number) {
  let i = 1;
  while (i < STOPS.length - 1 && v > STOPS[i][0]) i++;
  const [x0, c0] = STOPS[i - 1], [x1, c1] = STOPS[i];
  const t = Math.max(0, Math.min(1, (v - x0) / (x1 - x0 || 1)));
  const c = c0.map((a, k) => Math.round(a + (c1[k] - a) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

export interface HRow { name: string; values: [number, number][]; threshold?: number; note?: string }

export function Heatmap({ rows, start, end, bins = 96, annotations = [], unit = "%" }: { rows: HRow[]; start: number; end: number; bins?: number; annotations?: { ts: number }[]; unit?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const cvs = useRef<HTMLCanvasElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current!, canvas = cvs.current!;
    const LW = 168, TOP = 4, BOTTOM = 22, RH = 20;
    const span = end - start, bw = span / bins;
    const cells = rows.map((r) => {
      const sum = new Array(bins).fill(0), cnt = new Array(bins).fill(0), mx: (number | null)[] = new Array(bins).fill(null);
      for (const [t, v] of r.values) {
        if (v == null || t < start || t > end) continue;
        const k = Math.min(bins - 1, Math.floor((t - start) / bw));
        sum[k] += v; cnt[k]++; mx[k] = mx[k] == null ? v : Math.max(mx[k]!, v);
      }
      return { ...r, avg: sum.map((s, k) => (cnt[k] ? s / cnt[k] : null)), max: mx };
    });
    let W = 0;
    const draw = () => {
      W = el.clientWidth;
      const H = TOP + rows.length * RH + BOTTOM, dpr = devicePixelRatio || 1;
      canvas.width = W * dpr; canvas.height = H * dpr; canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
      const c = canvas.getContext("2d")!;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, W, H);
      const gw = W - LW - 4, cw = gw / bins;
      c.textBaseline = "middle";
      cells.forEach((r, i) => {
        const y = TOP + i * RH;
        c.font = "11.5px 'JetBrains Mono', monospace";
        c.fillStyle = r.note ? "#e2aa4a" : "#93a2b5"; c.textAlign = "right";
        const nm = r.name.length > 22 ? r.name.slice(0, 21) + "…" : r.name;
        c.fillText(nm, LW - 10, y + RH / 2);
        for (let k = 0; k < bins; k++) {
          const x = LW + k * cw, v = r.avg[k];
          c.fillStyle = v == null ? "#121a25" : loadColor(v);
          c.fillRect(x, y + 1, Math.max(1, Math.ceil(cw) - (cw > 4 ? 1 : 0)), RH - 2);
          if (r.threshold != null && r.max[k] != null && r.max[k]! > r.threshold && cw > 5) {
            c.fillStyle = "rgba(231,237,245,.9)"; c.fillRect(x + cw / 2 - 1, y + 3, 2, 2);
          }
        }
      });
      c.fillStyle = "#93a2b5"; c.font = "11px Inter, Pretendard"; c.textAlign = "center";
      for (let i = 0; i <= 6; i++) { const t = start + (span * i) / 6, x = LW + (gw * i) / 6; c.fillText(hm(t), Math.min(W - 18, Math.max(LW + 16, x)), H - BOTTOM / 2 + 2); }
      for (const a of annotations) {
        if (a.ts < start || a.ts > end) continue;
        const x = LW + ((a.ts - start) / span) * gw;
        c.strokeStyle = "#c7d2e0"; c.lineWidth = 1; c.setLineDash([2, 3]);
        c.beginPath(); c.moveTo(x, TOP); c.lineTo(x, TOP + rows.length * RH); c.stroke(); c.setLineDash([]);
      }
    };
    draw();
    const move = (e: MouseEvent) => {
      const rc = canvas.getBoundingClientRect(), x = e.clientX - rc.left, y = e.clientY - rc.top;
      const gw = W - LW - 4, i = Math.floor((y - TOP) / RH), k = Math.floor(((x - LW) / gw) * bins);
      const t = tip.current!;
      if (i < 0 || i >= cells.length || k < 0 || k >= bins) { t.style.display = "none"; return; }
      const r = cells[i], t0 = start + k * bw;
      t.innerHTML = `<div class="t">${time(t0)} – ${time(t0 + bw)} KST</div><div class="r">${r.name}<b>${r.avg[k] == null ? "수집 없음" : `평균 ${num(r.avg[k])}${unit}`}</b></div>${r.max[k] != null ? `<div class="r">구간 최대<b>${num(r.max[k])}${unit}</b></div>` : ""}${r.note ? `<div class="r" style="color:#e2aa4a">${r.note}</div>` : ""}`;
      t.style.display = "block"; t.style.left = `${Math.min(x + 14, W - t.offsetWidth - 4)}px`; t.style.top = `${y + 12}px`;
    };
    const leave = () => { tip.current!.style.display = "none"; };
    canvas.addEventListener("mousemove", move); canvas.addEventListener("mouseleave", leave);
    const ro = new ResizeObserver(draw); ro.observe(el);
    return () => { ro.disconnect(); canvas.removeEventListener("mousemove", move); canvas.removeEventListener("mouseleave", leave); };
  }, [rows, start, end, bins, annotations, unit]);

  const grad = [0, 50, 75, 85, 95, 110].map((v) => `${loadColor(v)} ${(v / 110) * 100}%`).join(",");
  return (
    <div>
      <div ref={host} style={{ position: "relative" }}><canvas ref={cvs} /><div className="tip" ref={tip} /></div>
      <div className="hs" style={{ marginTop: 8, paddingLeft: 168, fontSize: 11, color: "var(--text-2)", gap: 10 }}>
        <span>0{unit}</span><span style={{ width: 160, height: 8, borderRadius: 2, background: `linear-gradient(90deg,${grad})` }} /><span>110{unit}</span>
        <span className="hs" style={{ marginLeft: 12 }}><span style={{ width: 4, height: 4, background: "#e7edf5" }} />구간 안에서 임계치 초과</span>
        <span className="hs" style={{ marginLeft: 12 }}><span style={{ width: 12, height: 8, background: "#121a25", border: "1px solid #293444" }} />수집 없음</span>
        <span className="hs" style={{ marginLeft: 12 }}><span style={{ width: 10, borderTop: "1px dashed #c7d2e0" }} />설정 변경</span>
      </div>
    </div>
  );
}
