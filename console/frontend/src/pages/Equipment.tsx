import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import type { Device } from "../api/types";
import { useApp, usePoll } from "../hooks/useApp";
import { PageHead } from "../components/layout/Shell";
import { Async, DataTable, Dot, Empty, ErrorState, Loading, Meter, Panel, Seg, Source, Tabs, Tag } from "../components/ui";
import { Room } from "../components/equipment/Room";
import { Inspector } from "../components/equipment/Inspector";
import { SingleLine } from "../components/equipment/SingleLine";
import { TimeSeries } from "../components/charts/TimeSeries";
import { Heatmap } from "../components/charts/Heatmap";
import { Phasor } from "../components/charts/Phasor";
import { mdTime, num, time } from "../lib/format";
import { consTone, levelText, levelTone, sevText, sevTone, siteName } from "../lib/status";

type Tab = "trend" | "sld" | "phase" | "heat" | "history" | "list";

export default function Equipment({ query }: { query: URLSearchParams }) {
  const { meta, range } = useApp();
  const ov = usePoll(() => api.overview(), []);
  const se = usePoll(() => api.series(range), [range]);
  const tr = usePoll(() => api.trace(), []);
  const siteCodes = useMemo(() => {
    const c = Object.keys(meta.sites);
    if (ov.data?.devices.some((d) => !d.site)) c.push("?");
    return c;
  }, [meta, ov.data]);
  const [site, setSite] = useState(query.get("site") || siteCodes[0] || "A");
  const [sel, setSel] = useState<string | null>(query.get("d"));
  const [tab, setTab] = useState<Tab>((sessionStorage.getItem("al.eq.tab") as Tab) || "trend");
  const devs = useMemo(() => (ov.data?.devices || []).filter((d) => (d.site || "?") === site), [ov.data, site]);

  useEffect(() => {
    if (!devs.length) return;
    if (!sel || !devs.some((d) => d.key === sel)) {
      const first = devs.find((d) => d.consistency.sev === "bad") || devs.find((d) => d.level !== "normal") || devs[0];
      setSel(first.key);
    }
  }, [devs, sel]);
  useEffect(() => { history.replaceState(null, "", `#/equipment?site=${encodeURIComponent(site)}${sel ? `&d=${encodeURIComponent(sel)}` : ""}`); }, [site, sel]);

  const cur = devs.find((d) => d.key === sel) || null;
  const label = (c: string) => (c === "?" ? "사이트 미상" : siteName(meta, c));
  const pickTab = (t: Tab) => { sessionStorage.setItem("al.eq.tab", t); setTab(t); };

  return (
    <div className="page">
      <PageHead title="설비 모니터링" desc="전기실별 설비 배치, 선택한 설비의 계측값과 경보 경로를 확인합니다."
        tools={<>
          <span className="basis">기준 <b>{ov.data ? time(ov.data.ts) : "—"}</b> KST</span>
          <Seg value={site} onChange={(v) => { setSite(v); setSel(null); }} options={siteCodes.map((c) => [c, <span className="hs" key={c}>{label(c)}<span className="note">{(ov.data?.devices || []).filter((d) => (d.site || "?") === c).length}</span></span>] as [string, React.ReactNode])} />
        </>} />

      <div className="g" style={{ gridTemplateRows: "minmax(470px, auto)" }}>
        <Panel className="s8" title={`${label(site)} 설비 배치도`} sub="설비를 누르면 오른쪽에 상세가 표시됩니다"
          actions={<span className="hs note" style={{ gap: 12 }}><span className="hs"><Dot tone="ok" />정상</span><span className="hs"><Dot tone="warn" />경고</span><span className="hs"><Dot tone="bad" />위험</span><span className="hs"><Dot tone="stale" />수집 끊김</span></span>}
          footer={<><span>설비 전면: 분전반 상별 부하율 · UPS 잔량 5단 · PDU 출력 부하율 (임계치를 넘으면 경고색)</span><span className="ml-auto">위치는 테스트베드 구성 기준 개념 배치</span></>}>
          {ov.data ? (devs.length ? <Room devices={devs} selected={sel} onSelect={setSel} height={430} /> : <Empty title="이 사이트에 수집된 설비가 없습니다" />) : ov.error ? <ErrorState detail={ov.error} /> : <Loading rows={6} />}
        </Panel>
        <Panel className="s4" title="설비 상세" sub={cur ? cur.id : ""} source={<Source>Prometheus · Alertmanager · 기록기</Source>} scroll style={{ maxHeight: 640 }}>
          {cur && ov.data ? <Inspector d={cur} meta={meta} se={se.data} trace={tr.data?.rows || []} ts={ov.data.ts} /> : <Empty title="설비를 선택하세요" />}
        </Panel>
      </div>

      <section className="panel">
        <Tabs value={tab} onChange={pickTab} items={[
          ["trend", "계측 추이"], ["sld", "단선결선도"], ["phase", "3상 전류"], ["heat", "부하율 히트맵"],
          ["history", "상태 이력", (tr.data?.events || []).filter((e) => devs.some((d) => matchEvent(d, e.labels))).length], ["list", "설비 목록", devs.length],
        ]} />
        <div className="panel-b" style={{ minHeight: 320 }}>
          {tab === "trend" && <Async {...se}>{(s) => <TrendTab s={s} devs={devs} meta={meta} />}</Async>}
          {tab === "sld" && (ov.data ? <SingleLine devices={devs} selected={sel} onSelect={setSel} /> : <Loading />)}
          {tab === "phase" && <PhaseTab devs={devs} />}
          {tab === "heat" && <Async {...se}>{(s) => {
            const rows = ["panel", "pdu"].flatMap((fk) => (s.families[fk]?.series || []).filter((x) => (x.site || "?") === site || devs.some((d) => d.id === x.id))
              .map((x) => ({ name: x.name, values: x.values, threshold: meta.families[fk].threshold.value, note: !x.site || /[=(]/.test(x.name) ? "라벨이 바뀐 계열" : undefined })));
            return rows.length ? <Heatmap rows={rows} start={s.start} end={s.end} bins={120} annotations={s.annotations} /> : <Empty />;
          }}</Async>}
          {tab === "history" && <Async {...tr}>{(t) => <HistoryTab events={t.events.filter((e) => devs.some((d) => matchEvent(d, e.labels)))} />}</Async>}
          {tab === "list" && <ListTab devs={devs} sel={sel} onSel={setSel} />}
        </div>
      </section>
    </div>
  );
}

function matchEvent(d: Device, lb: Record<string, string>) {
  return lb.equipment_id ? lb.equipment_id === d.id : lb.instance === d.id;
}

function TrendTab({ s, devs, meta }: { s: any; devs: Device[]; meta: any }) {
  const ids = new Set(devs.map((d) => d.id));
  const cards = (["panel", "ups", "pdu"] as const).map((fk) => {
    const fam = s.families[fk];
    const list = (fam?.series || []).filter((x: any) => ids.has(x.id));
    return { fk, fam, list };
  }).filter((c) => c.fam);
  return (
    <div className="g">
      {cards.map(({ fk, fam, list }) => (
        <div key={fk} className="s4" style={{ minWidth: 0 }}>
          <div className="hs" style={{ marginBottom: 6 }}><b style={{ fontSize: 13, fontWeight: 600 }}>{fam.name} {fam.metric_name}</b><span className="note">({fam.unit}) · 임계 {fam.threshold.op} {fam.threshold.value}</span><span className="ml-auto"><Source>query_range · step {s.step}s</Source></span></div>
          {list.length ? <TimeSeries series={list.map((x: any) => ({ name: x.name, values: x.values }))} unit={fam.unit} height={220} yMin={0} yMax={fk === "ups" ? 100 : 110}
            xMin={s.start} xMax={s.end} thresholds={[{ ...meta.families[fk].threshold, label: `${meta.families[fk].threshold.value}${fam.unit}` }]} annotations={s.annotations} legend="table" stat={fk === "ups" ? "min" : "max"} /> : <Empty title="시계열 없음" />}
        </div>
      ))}
    </div>
  );
}

function PhaseTab({ devs }: { devs: Device[] }) {
  const panels = devs.filter((d) => d.family === "panel" && d.level !== "stale");
  if (!panels.length) return <Empty title="분전반 계측이 없습니다" />;
  return (
    <div className="g">
      {panels.map((d) => (
        <div key={d.key} className="s6" style={{ display: "grid", gridTemplateColumns: d.phases.length >= 3 ? "220px 1fr" : "1fr", gap: 16, alignItems: "center", minWidth: 0 }}>
          {d.phases.length >= 3 && <div><Phasor phases={d.phases} size={210} /><div className="note" style={{ textAlign: "center", fontSize: 11 }}>위상 120° 가정 · 실선 원 정격 · 점선 원 정격 90%</div></div>}
          <div style={{ minWidth: 0 }}>
            <div className="hs" style={{ marginBottom: 8 }}><b className="mono">{d.id}</b><span className="note">{d.phases.length >= 3 ? "3상 계측" : "단상 계측"}</span>
              {d.imbalance != null && <span className="ml-auto note">전류 불평형률 <b style={{ color: d.imbalance > 20 ? "var(--warn)" : "var(--text)" }}>{num(d.imbalance)}%</b> (최대 편차 / 평균)</span>}</div>
            <table className="tbl dense">
              <thead><tr><th>상</th><th>부하율</th><th className="r">전류</th><th className="r">정격</th></tr></thead>
              <tbody>{d.phases.map((p) => <tr key={p.phase}><td className="mono">{p.phase}</td><td><Meter value={p.value} threshold={d.threshold} max={110} /></td><td className="r">{num(p.current_a)}<span className="unit">A</span></td><td className="r">{num(p.rated_a, 0)}<span className="unit">A</span></td></tr>)}</tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}

const EVT: Record<string, [string, any]> = { firing: ["발생", "warn"], pending: ["대기", "info"], resolved: ["해제", "ok"] };
function HistoryTab({ events }: { events: { ts: number; kind: string; labels: Record<string, string> }[] }) {
  return (
    <div style={{ maxHeight: 420, overflow: "auto" }}>
      <DataTable dense rows={events} rowKey={(e) => e.ts + e.kind + JSON.stringify(e.labels)} empty="콘솔 실행 이후 기록된 상태 변화가 없습니다"
        cols={[
          { key: "t", head: "기록 시각 (KST)", render: (e) => <span className="mono">{mdTime(e.ts)}</span>, sort: (e) => e.ts },
          { key: "k", head: "변화", render: (e) => <Tag tone={(EVT[e.kind] || [e.kind, "neutral"])[1]}>{(EVT[e.kind] || [e.kind])[0]}</Tag> },
          { key: "a", head: "경보", render: (e) => <span className="mono">{e.labels.alertname}</span> },
          { key: "d", head: "설비", render: (e) => <span className="id">{e.labels.equipment_id || e.labels.instance}{e.labels.phase ? ` ${e.labels.phase}` : ""}</span> },
          { key: "s", head: "등급", render: (e) => <Tag tone={sevTone(e.labels.severity)}>{sevText(e.labels.severity)}</Tag> },
          { key: "l", head: "site / team", render: (e) => <span className="mono muted" style={{ fontSize: 12 }}>{e.labels.site ?? "∅"} / {e.labels.team ?? "∅"}{e.labels.exported_team ? ` (exported_team=${e.labels.exported_team})` : ""}</span> },
        ]} />
      <div className="note" style={{ marginTop: 8 }}>콘솔이 Prometheus /api/v1/alerts 를 주기적으로 읽어 대기·발생·해제 전환을 기록합니다.</div>
    </div>
  );
}

function ListTab({ devs, sel, onSel }: { devs: Device[]; sel: string | null; onSel: (k: string) => void }) {
  return (
    <DataTable rows={devs} rowKey={(d) => d.key} selected={sel} onRow={(d) => onSel(d.key)}
      cols={[
        { key: "s", head: "", width: 24, render: (d) => <Dot tone={levelTone(d)} /> },
        { key: "id", head: "설비", render: (d) => <span className="id">{d.id}</span>, sort: (d) => d.id },
        { key: "f", head: "유형", render: (d) => d.family_name },
        { key: "v", head: "계측값", render: (d) => d.level === "stale" ? <span className="note">수집 끊김</span> : <Meter value={d.value} threshold={d.threshold} max={d.family === "ups" ? 100 : 110} unit={d.unit} />, sort: (d) => d.value ?? -1 },
        { key: "a", head: "전류 / 정격", align: "r", render: (d) => d.current_a != null ? <span className="mono">{num(d.current_a)} / {num(d.rated_a, 0)} A</span> : "—" },
        { key: "l", head: "상태", render: (d) => <Tag tone={levelTone(d)}>{levelText(d)}</Tag> },
        { key: "al", head: "경보", render: (d) => d.alert ? <Tag tone={d.alert.state === "firing" ? sevTone(d.alert.severity) : "info"}>{d.alert.state === "firing" ? "발생" : "대기"}</Tag> : <span className="muted">—</span> },
        { key: "r", head: "실제 수신처", render: (d) => <span className="mono" style={{ color: d.consistency.code === "misrouted" ? "var(--bad)" : undefined }}>{d.receivers.join(", ") || "—"}</span> },
        { key: "e", head: "기대 수신처", render: (d) => <span className="mono muted">{d.expected_receiver || "—"}</span> },
        { key: "c", head: "정합성", render: (d) => <Tag tone={consTone(d.consistency.code)} title={d.consistency.detail}>{d.consistency.text}</Tag> },
      ]} />
  );
}
