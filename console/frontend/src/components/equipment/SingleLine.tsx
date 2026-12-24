import type { Device } from "../../api/types";
import { COLORS, levelTone } from "../../lib/status";
import { num } from "../../lib/format";

// 개념 단선결선도: 수전 → 차단기 → 변압기 → 저압 모선 → 분전반 / UPS → PDU
// 수전·변압기·모선은 계측하지 않으므로 회색으로 표시한다.
const BW = 132, BH = 56, GAP = 18;

function Box({ d, x, y, selected, onSelect }: { d: Device; x: number; y: number; selected: boolean; onSelect: (k: string) => void }) {
  const tone = levelTone(d);
  const col = selected ? COLORS.info : tone === "ok" ? "#3a6a58" : (COLORS as any)[tone] || COLORS.stale;
  const stale = d.level === "stale";
  const sub = d.phases.length > 1 ? d.phases.map((p) => num(p.value, 0)).join(" / ") + " %" : d.current_a != null ? `${num(d.current_a)} / ${num(d.rated_a, 0)} A` : d.receivers.length ? `→ ${d.receivers.join(", ")}` : "";
  return (
    <g onClick={() => onSelect(d.key)} style={{ cursor: "pointer" }}>
      <rect x={x} y={y} width={BW} height={BH} rx={4} fill="#151d29" stroke={col} strokeWidth={selected ? 2 : 1.2} strokeDasharray={stale || d.unidentified ? "4 3" : undefined} />
      <circle cx={x + 12} cy={y + 15} r={3.5} fill={(COLORS as any)[tone] || COLORS.stale} />
      <text x={x + 22} y={y + 19} fontSize={12} fontWeight={600} fontFamily="JetBrains Mono, monospace" fill="#e7edf5">{d.id.length > 14 ? d.id.slice(0, 13) + "…" : d.id}</text>
      <text x={x + BW - 8} y={y + 19} fontSize={11} textAnchor="end" fill="#6f7d90">{d.family_name}</text>
      <text x={x + 10} y={y + 36} fontSize={12} fill={tone === "bad" ? COLORS.bad : tone === "warn" ? COLORS.warn : "#e7edf5"}>{stale ? "수집 끊김" : `${d.metric_name} ${num(d.value)}${d.unit}`}</text>
      <text x={x + 10} y={y + 50} fontSize={11} fill="#6f7d90" fontFamily="JetBrains Mono, monospace">{sub}</text>
    </g>
  );
}

export function SingleLine({ devices, selected, onSelect }: { devices: Device[]; selected: string | null; onSelect: (k: string) => void }) {
  const panels = devices.filter((d) => d.family === "panel");
  const upss = devices.filter((d) => d.family === "ups");
  const pdus = devices.filter((d) => d.family === "pdu");
  const branches: { d: Device; kids: Device[]; w: number; x?: number }[] = panels.map((d) => ({ d, kids: [], w: BW }));
  if (upss.length) {
    const ub = upss.map((d) => ({ d, kids: [] as Device[], w: BW }));
    pdus.forEach((p, i) => ub[i % ub.length].kids.push(p));
    ub.forEach((b) => { b.w = Math.max(BW, b.kids.length * (BW + GAP) - GAP); });
    branches.push(...ub);
  } else branches.push(...pdus.map((d) => ({ d, kids: [], w: BW })));
  const inner = branches.reduce((a, b) => a + b.w, 0) + GAP * Math.max(0, branches.length - 1);
  const W = Math.max(inner + 80, 420);
  const hasSub = branches.some((b) => b.kids.length);
  const H = hasSub ? 330 : 240;
  const cx = W / 2;
  let x = (W - inner) / 2;
  branches.forEach((b) => { b.x = x; x += b.w + GAP; });
  const centers = branches.map((b) => b.x! + b.w / 2);
  const busL = Math.min(cx, ...centers) - 10, busR = Math.max(cx, ...centers) + 10;
  const grey = "#4a5567";
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", maxHeight: H, display: "block" }} role="img" aria-label="단선결선도">
      <line x1={cx} y1={8} x2={cx} y2={30} stroke={grey} strokeWidth={1.5} />
      <rect x={cx - 7} y={30} width={14} height={14} fill="none" stroke={grey} strokeWidth={1.3} />
      <line x1={cx} y1={44} x2={cx} y2={58} stroke={grey} strokeWidth={1.5} />
      <circle cx={cx} cy={70} r={12} fill="none" stroke={grey} strokeWidth={1.3} />
      <circle cx={cx} cy={86} r={12} fill="none" stroke={grey} strokeWidth={1.3} />
      <line x1={cx} y1={98} x2={cx} y2={120} stroke={grey} strokeWidth={1.5} />
      <text x={cx + 14} y={20} fontSize={11} fill="#6f7d90">수전</text>
      <text x={cx + 14} y={41} fontSize={11} fill="#6f7d90">MCCB</text>
      <text x={cx + 20} y={82} fontSize={11} fill="#6f7d90">TR (미계측)</text>
      <line x1={busL} y1={120} x2={busR} y2={120} stroke="#6f7d90" strokeWidth={3} />
      <text x={busL} y={113} fontSize={11} fill="#6f7d90">저압 모선</text>
      {branches.map((b, i) => {
        const c = centers[i];
        return (
          <g key={b.d.key}>
            <line x1={c} y1={120} x2={c} y2={148} stroke={grey} strokeWidth={1.3} strokeDasharray={b.d.level === "stale" ? "3 3" : undefined} />
            <Box d={b.d} x={c - BW / 2} y={148} selected={selected === b.d.key} onSelect={onSelect} />
            {b.kids.length > 0 && <>
              <line x1={c} y1={148 + BH} x2={c} y2={230} stroke={grey} strokeWidth={1.3} />
              <line x1={b.x! + BW / 2} y1={230} x2={b.x! + b.w - BW / 2} y2={230} stroke={grey} strokeWidth={2} />
              {b.kids.map((k, j) => {
                const kx = b.x! + j * (BW + GAP) + BW / 2;
                return <g key={k.key}><line x1={kx} y1={230} x2={kx} y2={252} stroke={grey} strokeWidth={1.3} strokeDasharray={k.level === "stale" ? "3 3" : undefined} /><Box d={k} x={kx - BW / 2} y={252} selected={selected === k.key} onSelect={onSelect} /></g>;
              })}
            </>}
          </g>
        );
      })}
    </svg>
  );
}
