import type { Device } from "../../api/types";
import { COLORS, isOver, levelTone } from "../../lib/status";
import { num } from "../../lib/format";

// 아이소메트릭 전기실 배치도. 장식 없이 설비 형상·상태·선택만 표현한다.
const C = 0.8660254;
const SCALE = 1.45;
const DIMS: Record<string, [number, number, number]> = { panel: [36, 22, 74], ups: [44, 28, 62], pdu: [30, 32, 86] };
const ORDER: Record<string, number> = { panel: 0, ups: 1, pdu: 2 };
const FACE = { front: "#2a3443", side: "#1f2733", top: "#37414f", edge: "#46536a" };
const FACE_STALE = { front: "#1b222c", side: "#171d26", top: "#212935", edge: "#3a4555" };

type P = [number, number];
function proj(x: number, y: number, z = 0): P { return [(x - y) * C * SCALE, (x + y) * 0.5 * SCALE - z * SCALE]; }
const pts = (a: [number, number, number][]) => a.map(([x, y, z]) => proj(x, y, z).map((n) => n.toFixed(1)).join(",")).join(" ");
const front = (y0: number, x0: number, z0: number, w: number, h: number) => pts([[x0, y0, z0], [x0 + w, y0, z0], [x0 + w, y0, z0 + h], [x0, y0, z0 + h]]);
const side = (x0: number, y0: number, z0: number, d: number, h: number) => pts([[x0, y0, z0], [x0, y0 + d, z0], [x0, y0 + d, z0 + h], [x0, y0, z0 + h]]);
const top = (x0: number, y0: number, z: number, w: number, d: number) => pts([[x0, y0, z], [x0 + w, y0, z], [x0 + w, y0 + d, z], [x0, y0 + d, z]]);

function levelColor(v: number | null | undefined, d: Device) {
  if (v == null) return "#4a5567";
  return isOver(v, d.threshold) ? (d.threshold.severity === "critical" ? COLORS.bad : COLORS.warn) : COLORS.ok;
}

function Cabinet({ d, x, y, selected, onSelect }: { d: Device; x: number; y: number; selected: boolean; onSelect: (k: string) => void }) {
  const [w, dd, h] = DIMS[d.family] || DIMS.panel;
  const stale = d.level === "stale";
  const tone = levelTone(d);
  const f = stale ? FACE_STALE : FACE;
  const outline = selected ? COLORS.info : tone === "bad" ? COLORS.bad : tone === "warn" ? COLORS.warn : f.edge;
  const ow = selected ? 2 : tone === "bad" || tone === "warn" ? 1.4 : 0.8;
  const dash = stale || d.unidentified ? "4 3" : undefined;
  const fy = y + dd;
  const detail: JSX.Element[] = [];
  if (d.family === "panel") {
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) detail.push(<polygon key={`b${r}${c}`} points={front(fy, x + 6 + c * 6.5, h - 16 - r * 6.5, 4.5, 4.2)} fill={stale ? "#2a3240" : "#4a5567"} />);
    const ph = d.phases.length ? d.phases : [{ value: d.value } as any];
    ph.slice(0, 3).forEach((p: any, i: number) => {
      const bx = x + 7 + i * 8.5;
      detail.push(<polygon key={`t${i}`} points={front(fy, bx, 8, 5, 30)} fill="#151d29" stroke="#3a475a" strokeWidth={0.5} />);
      if (!stale && p.value != null) detail.push(<polygon key={`f${i}`} points={front(fy, bx, 8, 5, (30 * Math.min(110, p.value)) / 110)} fill={levelColor(p.value, d)} />);
    });
  } else if (d.family === "ups") {
    detail.push(<polygon key="lcd" points={front(fy, x + 6, h - 24, w - 12, 14)} fill="#15222a" stroke="#3a475a" strokeWidth={0.5} />);
    for (let i = 0; i < 5; i++) {
      const lit = !stale && (d.value ?? 0) >= (i + 0.5) * 20;
      detail.push(<polygon key={`s${i}`} points={front(fy, x + 8 + i * ((w - 16) / 5), h - 21, (w - 16) / 5 - 1.6, 8)} fill={lit ? levelColor(d.value, d) : "#1e2c33"} />);
    }
    for (let i = 0; i < 6; i++) detail.push(<polygon key={`v${i}`} points={front(fy, x + 6, 8 + i * 4, w - 12, 1.2)} fill="#3d4858" />);
  } else {
    detail.push(<polygon key="rk" points={front(fy, x + 2, 3, w - 4, h - 6)} fill="#171e29" />);
    for (let u = 0; u < 12; u++) detail.push(<polygon key={`u${u}`} points={front(fy, x + 4, 8 + u * 6.2, w - 13, 4.6)} fill="#212a37" stroke="#2c3646" strokeWidth={0.4} />);
    detail.push(<polygon key="strip" points={front(fy, x + w - 8, 6, 4.5, h - 12)} fill="#262f3d" stroke="#3a475a" strokeWidth={0.5} />);
    if (!stale && d.value != null) detail.push(<polygon key="sf" points={front(fy, x + w - 7.2, 7, 3, ((h - 14) * Math.min(110, d.value)) / 110)} fill={levelColor(d.value, d)} />);
  }
  const [dx, dy] = proj(x + w - 5, fy, h - 5);
  const [lx, ly] = proj(x + w / 2, fy + 16, 0);
  return (
    <g className="cab" onClick={() => onSelect(d.key)} style={{ cursor: "pointer" }} role="button" aria-label={`${d.id} 선택`}>
      {selected && <polygon points={top(x - 6, y - 6, 0, w + 12, dd + 12)} fill="rgba(76,150,218,.10)" stroke={COLORS.info} strokeWidth={1.2} strokeDasharray="5 3" />}
      <polygon points={front(fy, x, 0, w, h)} fill={f.front} stroke={outline} strokeWidth={ow} strokeDasharray={dash} />
      <polygon points={side(x + w, y, 0, dd, h)} fill={f.side} stroke={outline} strokeWidth={ow} strokeDasharray={dash} />
      <polygon points={top(x, y, h, w, dd)} fill={f.top} stroke={outline} strokeWidth={ow} strokeDasharray={dash} />
      {detail}
      <circle cx={dx} cy={dy} r={3.4} fill={COLORS[tone as keyof typeof COLORS] || COLORS.stale} stroke="#0b1018" strokeWidth={1} />
      <text x={lx} y={ly + 4} textAnchor="middle" fontSize={11.5} fontFamily="JetBrains Mono, monospace" fontWeight={selected ? 600 : 500} fill={selected ? "#e7edf5" : "#93a2b5"}>{d.id}</text>
      <text x={lx} y={ly + 18} textAnchor="middle" fontSize={11} fill={tone === "bad" ? COLORS.bad : tone === "warn" ? COLORS.warn : "#6f7d90"}>
        {stale ? "수집 끊김" : d.unidentified ? "식별 불가" : `${num(d.value)}${d.unit}`}
      </text>
    </g>
  );
}

export function Room({ devices, selected, onSelect, height = 380 }: { devices: Device[]; selected: string | null; onSelect: (k: string) => void; height?: number }) {
  const devs = [...devices].sort((a, b) => (ORDER[a.family] ?? 9) - (ORDER[b.family] ?? 9) || a.id.localeCompare(b.id));
  const gap = 44, pad = 26;
  const widths = devs.map((d) => (DIMS[d.family] || DIMS.panel)[0]);
  const RW = Math.max(160, pad * 2 + widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, devs.length - 1));
  const RD = 96, WH = 72;
  const corners = [proj(0, 0, WH), proj(RW, 0, WH), proj(0, RD + 30, 0), proj(RW, RD, -6), proj(0, RD, -6)];
  const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
  const x0 = Math.min(...xs) - 12, x1 = Math.max(...xs) + 12, y0 = Math.min(...ys) - 12, y1 = Math.max(...ys) + 14;
  let cx = pad;
  const placed = devs.map((d, i) => { const p = { d, x: cx, y: 16 }; cx += widths[i] + gap; return p; });
  const grid: JSX.Element[] = [];
  for (let i = 20; i < RW; i += 20) grid.push(<polyline key={`gx${i}`} points={pts([[i, 0, 0], [i, RD, 0]])} stroke="#1d2735" strokeWidth={0.7} fill="none" />);
  for (let j = 20; j < RD; j += 20) grid.push(<polyline key={`gy${j}`} points={pts([[0, j, 0], [RW, j, 0]])} stroke="#1d2735" strokeWidth={0.7} fill="none" />);
  return (
    <svg viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`} style={{ width: "100%", height, display: "block" }} role="img" aria-label="전기실 설비 배치도">
      <polygon points={front(RD, 0, -6, RW, 6)} fill="#0f151e" stroke="#293444" strokeWidth={0.8} />
      <polygon points={side(RW, 0, -6, RD, 6)} fill="#0d131b" stroke="#293444" strokeWidth={0.8} />
      <polygon points={top(0, 0, 0, RW, RD)} fill="#121a25" stroke="#293444" strokeWidth={0.8} />
      {grid}
      <polygon points={side(0, 0, 0, RD, WH)} fill="#121923" stroke="#293444" strokeWidth={0.8} />
      <polygon points={front(0, 0, 0, RW, WH)} fill="#141c27" stroke="#293444" strokeWidth={0.8} />
      <polygon points={top(0, 4, WH - 10, RW, 7)} fill="#1d2633" stroke="#33405a" strokeWidth={0.6} />
      {placed.map((p) => <Cabinet key={p.d.key} d={p.d} x={p.x} y={p.y} selected={selected === p.d.key} onSelect={onSelect} />)}
    </svg>
  );
}
