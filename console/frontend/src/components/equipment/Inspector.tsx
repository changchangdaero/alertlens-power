import { ArrowRight, Check, Minus, X } from "lucide-react";
import type { Device, Meta, SeriesResp, TraceRow } from "../../api/types";
import { Lbl, Meter, Tag } from "../ui";
import { TimeSeries } from "../charts/TimeSeries";
import { ago, dateTime, num, time } from "../../lib/format";
import { TRACE_CLASS, consTone, isOver, levelText, levelTone, recvName, sevText, siteName } from "../../lib/status";

const ISSUE_KEYS = ["location", "exported_site", "exported_team"];

/** 선택한 설비의 계측값·경보 경로·수집 라벨을 실제 응답 그대로 보여 준다. */
export function Inspector({ d, meta, se, trace, ts }: { d: Device; meta: Meta; se: SeriesResp | null; trace: TraceRow[]; ts: number }) {
  const fam = meta.families[d.family];
  const over = isOver(d.value, d.threshold);
  const row = trace.find((r) => r.device_key === d.key);
  const series = (se?.families[d.family]?.series || []).filter((s) => s.id === d.id && (!d.unidentified || !d.site || s.site === d.site));
  const step = (state: "ok" | "warn" | "bad" | "off", title: string, desc: React.ReactNode) => (
    <div className="step">
      <span className={`ic ${state}`}>{state === "ok" ? <Check size={13} /> : state === "off" ? <Minus size={13} /> : state === "bad" ? <X size={13} /> : <ArrowRight size={13} />}</span>
      <div><div className="tt">{title}</div><div className="dd">{desc}</div></div>
    </div>
  );
  const abnormal = d.level === "warning" || d.level === "critical";
  const alertState = d.alert ? (d.alert.state === "firing" ? "ok" : "warn") : abnormal ? "bad" : "off";
  const amState = !d.alert ? "off" : d.receivers.length ? (d.expected_receiver && !d.receivers.includes(d.expected_receiver) ? "bad" : "ok") : "warn";
  const whState = !row || row.kind !== "alert" ? "off" : row.received_at ? "ok" : "warn";
  return (
    <div>
      <div className="hs" style={{ marginBottom: 4 }}>
        <span className="mono" style={{ fontSize: 16, fontWeight: 600 }}>{d.id}</span>
        <Tag tone={levelTone(d)}>{levelText(d)}</Tag>
        {d.consistency.code !== "ok" && <Tag tone={consTone(d.consistency.code)} title={d.consistency.detail}>{d.consistency.text}</Tag>}
      </div>
      <div className="note" style={{ marginBottom: 12 }}>{d.family_name} · {siteName(meta, d.site)}{d.site_from && d.site_from !== "site" ? ` (site ← ${d.site_from} 라벨)` : ""} · {time(ts)} KST 기준</div>

      <div className="sec-t">계측값</div>
      <dl className="dl">
        <dt>{fam.metric_name}</dt><dd>{d.level === "stale" ? <span className="note">마지막 값 {num(d.last_value)}{d.unit} · 수집 끊김</span> : <Meter value={d.value} threshold={d.threshold} max={d.family === "ups" ? 100 : 110} unit={d.unit} />}</dd>
        <dt>임계치 (규칙)</dt><dd className="mono">{fam.alert} : {d.threshold.op} {d.threshold.value}{d.unit} · {sevText(d.threshold.severity)}{over ? <span style={{ color: "var(--warn)" }}> · 초과</span> : ""}</dd>
        {d.current_a != null && <><dt>{d.phases.length > 1 ? "최대상 전류 / 정격" : "전류 / 정격"}</dt><dd className="mono">{num(d.current_a)} A / {num(d.rated_a, 0)} A</dd></>}
        {d.imbalance != null && <><dt>전류 불평형률</dt><dd>{num(d.imbalance)}% <span className="note">최대 편차 / 평균</span></dd></>}
      </dl>
      {d.phases.length > 1 && (
        <table className="tbl dense" style={{ marginTop: 8 }}>
          <thead><tr><th>상</th><th className="r">부하율</th><th className="r">전류</th><th className="r">정격</th><th className="r">경보</th></tr></thead>
          <tbody>{d.phases.map((p) => (
            <tr key={p.phase}><td className="mono">{p.phase}</td>
              <td className="r" style={{ color: p.over ? "var(--warn)" : undefined }}>{num(p.value)}<span className="unit">%</span></td>
              <td className="r">{num(p.current_a)}<span className="unit">A</span></td><td className="r">{num(p.rated_a, 0)}<span className="unit">A</span></td>
              <td className="r">{p.alert ? <Tag tone="warn">발생</Tag> : p.over ? <Tag tone="bad">미발생</Tag> : <span className="muted">—</span>}</td></tr>
          ))}</tbody>
        </table>
      )}

      <div className="sec-t">경보 경로</div>
      <div className="stepper">
        {step(d.level === "stale" ? "bad" : "ok", "수집 (Prometheus scrape)", d.level === "stale" ? "최근 10분 안에 수집되던 시계열이 사라짐" : `시계열 ${d.phases.length || 1}개 · 식별 라벨 ${Object.keys(d.labels).filter((k) => ["equipment_id", "instance"].includes(k)).map((k) => `${k}=${d.labels[k]}`).join(", ")}`)}
        {step(alertState as any, "규칙 평가 (Prometheus 경보)", d.alert ? `${fam.alert} ${d.alert.state === "firing" ? "발생" : "대기"} · ${time(d.alert.activeAt)}부터` : abnormal ? <span style={{ color: "var(--bad)" }}>임계치를 넘었지만 경보가 생성되지 않음 (미발생 후보)</span> : "임계치 이내 · 경보 없음")}
        {step(amState as any, "Alertmanager 라우팅", d.alert ? (d.receivers.length ? <>수신처 <span className="mono">{d.receivers.join(", ")}</span> · 기대 <span className="mono">{d.expected_receiver || "—"}</span> ({recvName(meta, d.expected_receiver)}){row?.group ? <> · 묶음 {Object.entries(row.group.labels).map(([k, v]) => `${k}=${v || "∅"}`).join(", ")}</> : null}</> : "Alertmanager에 아직 도착하지 않음") : "해당 없음")}
        {step((whState === "ok" && amState === "bad" ? "bad" : whState) as any, "webhook 수신 (실측)", !row || row.kind !== "alert" ? "해당 없음" : row.received_at ? <>{dateTime(row.received_at)} · <span className="mono">{row.deliveries.find((x) => x.status === "firing")?.receiver}</span> 수신 ({ago(row.received_at)}){amState === "bad" ? <span style={{ color: "var(--bad)" }}> · 기대 수신처가 아님</span> : null}</> : "라우팅 결과만 있음 · webhook 수신 기록 없음 (수신 미확인)")}
      </div>
      {row && <div className="note" style={{ marginTop: 6 }}>경보 분석 구분: <Tag tone={TRACE_CLASS[row.class]?.tone}>{row.class_text}</Tag> <a href={`#/alerts?id=${encodeURIComponent(row.id || "cand:" + row.equipment_id)}`}>경보 분석에서 보기</a></div>}

      <div className="sec-t">수집 라벨</div>
      {d.label_issues.map((t) => <div key={t} className="banner warn" style={{ marginBottom: 6, padding: "6px 10px" }}>{t}</div>)}
      <div>{Object.entries(d.labels).filter(([k]) => k !== "__name__").sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => <Lbl key={k} k={k} v={v} mode={ISSUE_KEYS.includes(k) ? "chg" : ""} />)}</div>

      <div className="sec-t">최근 추이</div>
      {series.length ? <TimeSeries series={series.map((s) => ({ name: s.name, values: s.values }))} unit={d.unit} height={130} yMin={0} yMax={d.family === "ups" ? 100 : 110}
        xMin={se!.start} xMax={se!.end} thresholds={[{ ...d.threshold }]} annotations={se!.annotations} stat={d.threshold.op === "<" ? "min" : "max"} /> : <div className="note">조회 구간에 시계열이 없습니다</div>}
      <div className="note" style={{ marginTop: 10 }}>쿼리 <code style={{ fontSize: 11, color: "var(--text-2)" }}>{fam.query}</code></div>
    </div>
  );
}
