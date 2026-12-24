import type { Phase } from "../../api/types";
import { num } from "../../lib/format";

const ANG: Record<string, number> = { L1: 90, L2: -30, L3: 210 };
const COL: Record<string, string> = { L1: "#c9a26b", L2: "#4c96da", L3: "#59b6c9" };

/**
 * 3상 전류 페이저도. 상별 전류 크기만 계측하므로 위상각은 120° 간격으로 가정한다.
 * 바깥 실선 원 = 정격 전류, 점선 원 = 정격의 90%, 점선 삼각형 = 평균 전류 기준 평형 상태.
 */
export function Phasor({ phases, size = 200 }: { phases: Phase[]; size?: number }) {
  const cx = size / 2, cy = size / 2, R = size / 2 - 24;
  const rated = Math.max(...phases.map((p) => p.rated_a || 0), 1);
  const pt = (deg: number, r: number) => [cx + r * Math.cos((deg * Math.PI) / 180), cy - r * Math.sin((deg * Math.PI) / 180)];
  const avg = phases.reduce((a, p) => a + (p.current_a || 0), 0) / Math.max(1, phases.length);
  const ref = [90, -30, 210].map((d) => pt(d, (avg / rated) * R));
  const tips = phases.map((p) => pt(ANG[p.phase || "L1"] ?? 90, Math.min(1.08, (p.current_a || 0) / rated) * R));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="3상 전류 페이저도">
      <defs><marker id="ph-a" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="context-stroke" /></marker></defs>
      {[0.25, 0.5, 0.75].map((f) => <circle key={f} cx={cx} cy={cy} r={R * f} fill="none" stroke="#1d2735" />)}
      <circle cx={cx} cy={cy} r={R} fill="none" stroke="#3a475a" />
      <circle cx={cx} cy={cy} r={R * 0.9} fill="none" stroke="#d96565" strokeOpacity=".55" strokeDasharray="2 3" />
      {[90, -30, 210].map((d) => { const [x, y] = pt(d, R); return <line key={d} x1={cx} y1={cy} x2={x} y2={y} stroke="#1d2735" />; })}
      <polygon points={ref.map((p) => p.join(",")).join(" ")} fill="none" stroke="#6f7d90" strokeDasharray="4 3" />
      <polygon points={tips.map((p) => p.join(",")).join(" ")} fill="rgba(76,150,218,.08)" stroke="rgba(76,150,218,.5)" />
      {phases.map((p, i) => {
        const [x, y] = tips[i]; const c = COL[p.phase || "L1"] || "#93a2b5";
        const [lx, ly] = pt(ANG[p.phase || "L1"] ?? 90, R + 13);
        return (
          <g key={p.phase || i}>
            <line x1={cx} y1={cy} x2={x} y2={y} stroke={c} strokeWidth={2} markerEnd="url(#ph-a)" />
            <text x={lx} y={ly + 4} textAnchor="middle" fontSize={11} fontFamily="JetBrains Mono, monospace" fill={c}>{p.phase}</text>
          </g>
        );
      })}
      <circle cx={cx} cy={cy} r={2.5} fill="#93a2b5" />
      <title>{phases.map((p) => `${p.phase} ${num(p.current_a)} A`).join(" / ")}</title>
    </svg>
  );
}
