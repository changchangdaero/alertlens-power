import { useEffect, useMemo, useState } from "react";
import { Activity, BellRing, Check, Gauge, Minus, Search, Send, X } from "lucide-react";
import { api } from "../api/client";
import type { Meta, Trace, TraceRow } from "../api/types";
import { useApp, usePoll } from "../hooks/useApp";
import { PageHead } from "../components/layout/Shell";
import { Async, DataTable, Empty, Lbl, Panel, Source, Tag } from "../components/ui";
import { ago, dateTime, mdTime, num, time } from "../lib/format";
import { TRACE_CLASS, recvName, sevText, sevTone, shortSite } from "../lib/status";
import { DeliveryLanes } from "../components/alerts/DeliveryLanes";
import { rangeSec } from "../lib/format";

const CLASS_ORDER = ["missing", "rerouted", "merged", "unidentified", "am_missing", "unverified", "pending", "delivered"];
const rowKey = (r: TraceRow) => r.id || `cand:${r.equipment_id}`;

export default function Alerts({ query }: { query: URLSearchParams }) {
  const { meta, range } = useApp();
  const tr = usePoll(() => api.trace(), []);
  const dl = usePoll(() => api.deliveries(), []);
  const [q, setQ] = useState("");
  const [cls, setCls] = useState<string>("");
  const [site, setSite] = useState("");
  const [sev, setSev] = useState("");
  const [sel, setSel] = useState<string | null>(query.get("id"));
  const rows = tr.data?.rows || [];
  const filtered = useMemo(() => rows.filter((r) =>
    (!cls || r.class === cls) && (!site || r.site === site) && (!sev || r.severity === sev) &&
    (!q || [r.id, r.alertname, r.equipment_id, r.team, ...(r.receivers || [])].some((x) => x && x.toLowerCase().includes(q.toLowerCase()))))
    .sort((a, b) => CLASS_ORDER.indexOf(a.class) - CLASS_ORDER.indexOf(b.class) || (b.since || 0) - (a.since || 0)), [rows, cls, site, sev, q]);
  useEffect(() => {
    if (!rows.length) return;
    if (!sel || !rows.some((r) => rowKey(r) === sel)) {
      const first = [...rows].sort((a, b) => CLASS_ORDER.indexOf(a.class) - CLASS_ORDER.indexOf(b.class))[0];
      setSel(rowKey(first));
    }
  }, [rows]);
  useEffect(() => { if (sel) history.replaceState(null, "", `#/alerts?id=${encodeURIComponent(sel)}`); }, [sel]);
  const cur = rows.find((r) => rowKey(r) === sel) || null;
  const counts = CLASS_ORDER.map((c) => [c, rows.filter((r) => r.class === c).length] as const).filter(([, n]) => n);

  return (
    <div className="page">
      <PageHead title="경보 분석" desc="Prometheus 활성 경보 · Alertmanager 수신 경보 · webhook 수신 기록을 경보 단위로 연결해 단계별로 확인합니다."
        tools={<span className="basis">기준 <b>{tr.data ? time(tr.data.ts) : "—"}</b> KST</span>} />
      <Async {...tr}>{(t) => <>
        {(!t.sources.prometheus || !t.sources.alertmanager) && <div className="banner" style={{ marginBottom: 12 }}><X size={16} /><b>{[!t.sources.prometheus && "Prometheus", !t.sources.alertmanager && "Alertmanager"].filter(Boolean).join(" · ")} 에 연결할 수 없습니다.</b> 경보 목록이 비어 있어도 '경보 없음'을 뜻하지 않습니다.</div>}
        <Flow t={t} /></>}</Async>

      <div className="hs" style={{ flexWrap: "wrap", gap: 10 }}>
        <label className="hs" style={{ position: "relative" }}>
          <Search size={14} style={{ position: "absolute", left: 10, color: "var(--text-3)" }} />
          <input className="inp" style={{ paddingLeft: 30, width: 260 }} placeholder="경보 ID · 설비 · 경보명 · 수신처" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="chips">
          <button className={`chip ${!cls ? "on" : ""}`} onClick={() => setCls("")}>전체 <span className="n">{rows.length}</span></button>
          {counts.map(([c, n]) => <button key={c} className={`chip ${cls === c ? "on" : ""}`} onClick={() => setCls(cls === c ? "" : c)} title={TRACE_CLASS[c]?.desc}>
            <span className={`dot ${TRACE_CLASS[c]?.tone === "neutral" ? "off" : TRACE_CLASS[c]?.tone}`} />{TRACE_CLASS[c]?.text} <span className="n">{n}</span></button>)}
        </div>
        <div className="ml-auto hs">
          <select className="sel" value={site} onChange={(e) => setSite(e.target.value)}><option value="">전체 사이트</option>{Object.entries(meta.sites).map(([c, s]) => <option key={c} value={c}>{s.name}</option>)}</select>
          <select className="sel" value={sev} onChange={(e) => setSev(e.target.value)}><option value="">전체 등급</option><option value="critical">위험</option><option value="warning">경고</option></select>
        </div>
      </div>

      <div className="g" style={{ alignItems: "start" }}>
        <div className={`col ${cur ? "s8" : "s12"}`}>
        <Panel title="경보 목록" sub={`${filtered.length}건`} flush source={<Source>/api/v1/alerts · /api/v2/alerts · 기록기</Source>}
          footer={<span>라우팅 결과(Alertmanager 수신처)만 있고 webhook 수신 기록이 없으면 <b style={{ color: "var(--text-2)" }}>수신 미확인</b>으로 표시하며, 실제 수신 완료로 보지 않습니다.</span>}>
          <div className="alert-tbl" style={{ overflowX: "auto" }}>
            <DataTable dense rows={filtered} rowKey={rowKey} selected={sel} onRow={(r) => setSel(rowKey(r))} empty={tr.data && !tr.data.sources.prometheus ? "Prometheus 연결 실패 — 경보를 확인할 수 없습니다" : "조건에 맞는 경보가 없습니다"}
              rowClass={(r) => (r.kind === "candidate" ? "cand" : "")}
              cols={[
                { key: "id", head: "경보 ID", className: "col-id", render: (r) => r.id ? <span className="mono muted" title={r.id_source === "alertmanager" ? "Alertmanager fingerprint" : "Prometheus 라벨 해시 (Alertmanager 미수신)"}>{r.id.slice(0, 10)}</span> : <span className="note">후보</span> },
                { key: "a", head: "경보", render: (r) => <span className="mono" style={{ fontSize: 12 }}>{r.alertname}</span>, sort: (r) => r.alertname },
                { key: "e", head: "equipment_id", render: (r) => <span className="id">{r.equipment_id}{r.phase ? <span className="muted"> {r.phase}</span> : null}</span>, sort: (r) => r.equipment_id },
                { key: "s", head: "site", render: (r) => r.site ? <span className="mono">{r.site}{r.site_label && r.site_label !== "site" ? <span className="muted"> ({r.site_label})</span> : null}</span> : <span className="muted">∅</span> },
                { key: "t", head: "team", render: (r) => <span className="mono">{r.team ?? <span className="muted">∅</span>}</span> },
                { key: "v", head: "severity", render: (r) => <Tag tone={sevTone(r.severity)}>{sevText(r.severity)}</Tag> },
                { key: "since", head: "발생 (KST)", className: "col-since", render: (r) => <span className="mono">{r.since ? time(r.since) : "—"}</span>, sort: (r) => r.since || 0 },
                { key: "r", head: "수신처", render: (r) => r.receivers.length ? <span className="mono" style={{ color: r.class === "rerouted" ? "var(--bad)" : undefined }}>{r.receivers.join(", ")}</span> : <span className="muted">—</span> },
                { key: "g", head: "경로 (묶음)", className: "col-grp", render: (r) => r.group ? <span className="mono muted" style={{ fontSize: 11.5 }}>{Object.entries(r.group.labels).filter(([k]) => k !== "alertname").map(([k, v]) => `${k}=${v || "∅"}`).join(",") || "site 없음"}{r.group.size > 1 ? ` ×${r.group.size}` : ""}</span> : <span className="muted">—</span> },
                { key: "rx", head: "실제 수신 (KST)", render: (r) => r.received_at ? <span className="mono">{time(r.received_at)}</span> : <span className="muted">{r.kind === "candidate" ? "—" : "미확인"}</span>, sort: (r) => r.received_at || 0 },
                { key: "c", head: "구분", render: (r) => <Tag tone={TRACE_CLASS[r.class]?.tone} title={TRACE_CLASS[r.class]?.desc}>{r.class_text}</Tag> },
              ]} />
          </div>
        </Panel>
        <Panel title="수신처별 전달 타임라인" sub="webhook 기록기 실측 · 조회 기간 기준" source={<Source>{meta.endpoints.recorder || "기록기 미설정"}</Source>}>
          {dl.data ? (Array.isArray(dl.data.deliveries)
            ? <DeliveryLanes records={dl.data.deliveries as any} start={Date.now() / 1000 - rangeSec(range)} end={Date.now() / 1000} receivers={Object.keys(meta.receivers)} />
            : <Empty title="webhook 기록기에 연결하지 않았습니다">{dl.data.error || "config.json 의 recorder_url 을 설정하면 실제 전달 구간을 표시합니다"}</Empty>)
            : dl.error ? <Empty title="기록기 응답 없음">{dl.error}</Empty> : null}
        </Panel>
        </div>
        {cur && tr.data && <Panel className="s4" title="경보 상세" sub={cur.id ? cur.id.slice(0, 16) : "미발생 후보"} actions={<button className="btn sm ghost" onClick={() => setSel(null)} aria-label="닫기"><X size={14} /></button>} scroll style={{ maxHeight: 820 }}>
          <Detail r={cur} t={tr.data} meta={meta} />
        </Panel>}
      </div>
    </div>
  );
}

function Flow({ t }: { t: Trace }) {
  const s = t.stages;
  const lag = s.collect.last ? Date.now() / 1000 - s.collect.last : null;
  const st = [
    { icon: Activity, name: "1 · 수집", tone: !s.collect.ok || s.collect.up < s.collect.targets || !s.collect.targets ? "bad" : lag != null && lag > 60 ? "warn" : "ok", tag: !s.collect.ok ? "확인 불가" : !s.collect.targets ? "대상 없음" : s.collect.up < s.collect.targets ? "일부 실패" : lag != null && lag > 60 ? "지연" : "정상",
      big: s.collect.ok ? `${s.collect.up}/${s.collect.targets}` : "—", unit: "대상 정상", ln: `설비 시계열 ${s.collect.devices}대 · 마지막 ${s.collect.last ? ago(s.collect.last) : "—"}` },
    { icon: Gauge, name: "2 · 규칙 평가", tone: !s.evaluate.ok || s.evaluate.candidates ? "bad" : "ok", tag: !s.evaluate.ok ? "확인 불가" : s.evaluate.candidates ? `미발생 후보 ${s.evaluate.candidates}` : "정상",
      big: s.evaluate.ok ? `${s.evaluate.firing}` : "—", unit: "발생", ln: `대기 ${s.evaluate.pending} · 미발생 후보 ${s.evaluate.candidates}` },
    { icon: BellRing, name: "3 · Alertmanager", tone: !s.alertmanager.ok || s.alertmanager.merged ? "bad" : "ok", tag: !s.alertmanager.ok ? "확인 불가" : s.alertmanager.merged ? `병합 ${s.alertmanager.merged}` : "정상",
      big: s.alertmanager.ok ? `${s.alertmanager.active}` : "—", unit: "활성 경보", ln: `알림 묶음 ${s.alertmanager.groups} · 사이트 병합 ${s.alertmanager.merged}` },
    { icon: Send, name: "4 · webhook 수신", tone: !s.webhook.configured ? "neutral" : !s.webhook.ok ? "bad" : "ok", tag: !s.webhook.configured ? "미설정" : !s.webhook.ok ? "연결 실패" : "수신 중",
      big: s.webhook.configured && s.webhook.ok ? `${s.webhook.records_1h}` : "—", unit: "최근 1시간", ln: !s.webhook.configured ? "config.json recorder_url 미설정" : s.webhook.ok ? `마지막 수신 ${s.webhook.last ? time(s.webhook.last) : "—"}` : s.webhook.error || "" },
  ];
  return (
    <div className="flow">
      {st.map((x) => { const I = x.icon; return (
        <div key={x.name} className="flow-st">
          <div className="hd"><I size={16} strokeWidth={1.8} />{x.name}<Tag tone={x.tone as any}>{x.tag}</Tag></div>
          <div className="big">{x.big}<span>{x.unit}</span></div>
          <div className="ln">{x.ln}</div>
        </div>); })}
    </div>
  );
}

function Detail({ r, t, meta }: { r: TraceRow; t: Trace; meta: Meta }) {
  const c = TRACE_CLASS[r.class];
  const idKey = r.labels_prom?.equipment_id ? "equipment_id" : "instance";
  const events = [
    ...t.events.filter((e) => e.labels.alertname === r.alertname && (e.labels.equipment_id || e.labels.instance) === r.equipment_id && (!r.phase || e.labels.phase === r.phase))
      .map((e) => ({ ts: e.ts, src: "Prometheus", text: { firing: "경보 발생", pending: "평가 대기 (for)", resolved: "경보 해제" }[e.kind] || e.kind, extra: `site=${e.labels.site ?? "∅"} team=${e.labels.team ?? "∅"}` })),
    ...(r.am_starts ? [{ ts: r.am_starts, src: "Alertmanager", text: "경보 수신 · 라우팅", extra: r.receivers.join(", ") }] : []),
    ...r.deliveries.map((d) => ({ ts: d.ts, src: "webhook", text: d.status === "resolved" ? "해제 알림 수신" : "알림 수신", extra: `${d.receiver} · ${Object.entries(d.groupLabels || {}).map(([k, v]) => `${k}=${v || "∅"}`).join(",")} · ${d.count}건 묶음` })),
  ].sort((a, b) => b.ts - a.ts);
  const ic = (s: "ok" | "warn" | "bad" | "off") => <span className={`ic ${s}`}>{s === "ok" ? <Check size={13} /> : s === "off" ? <Minus size={13} /> : <X size={13} />}</span>;
  const promL = r.labels_prom || r.series_labels || {};
  const amL = r.labels_am || {};
  const keys = [...new Set([...Object.keys(promL), ...Object.keys(amL)])].filter((k) => k !== "__name__").sort();
  return (
    <div>
      <div className="hs" style={{ marginBottom: 4 }}><span className="mono" style={{ fontSize: 15, fontWeight: 600 }}>{r.alertname}</span><Tag tone={c?.tone}>{r.class_text}</Tag></div>
      <div className="note">{r.equipment_id}{r.phase ? ` ${r.phase}` : ""} · {shortSite(meta, r.site)} · {c?.desc}</div>

      <div className="sec-t">단계별 근거</div>
      <div className="stepper">
        <div className="step">{ic("ok")}<div><div className="tt">수집</div><div className="dd">{r.kind === "candidate" ? <>계측값 {num(r.value)}{r.unit} — 임계치 초과 상태로 수집 중</> : <>시계열 라벨 <span className="mono">{idKey}={promL[idKey]}</span></>}</div></div></div>
        <div className="step">{ic(r.kind === "candidate" ? "bad" : r.state === "firing" ? "ok" : "warn")}<div><div className="tt">규칙 평가 · Prometheus</div><div className="dd">
          {r.kind === "candidate" ? <span style={{ color: "var(--bad)" }}>경보 없음. 규칙 선택자가 이 시계열을 찾지 못했을 수 있습니다{r.site_label && r.site_label !== "site" ? ` (site 라벨 없음 → ${r.site_label})` : ""}.</span>
            : <>{r.state === "firing" ? "발생" : "대기"} · {dateTime(r.since)} · 값 {num(r.value)}{r.unit}</>}</div></div></div>
        <div className="step">{ic(!r.receivers.length ? (r.kind === "candidate" ? "off" : "bad") : r.class === "rerouted" || r.class === "merged" ? "bad" : "ok")}<div><div className="tt">Alertmanager 라우팅</div><div className="dd">
          {r.receivers.length ? <>수신처 <span className="mono" style={{ color: r.class === "rerouted" ? "var(--bad)" : undefined }}>{r.receivers.join(", ")}</span> · 기대 <span className="mono">{r.expected || "—"}</span> ({recvName(meta, r.expected)})
            {r.group && <div>묶음 <span className="mono">{Object.entries(r.group.labels).map(([k, v]) => `${k}=${v || "∅"}`).join(", ")}</span> · 경보 {r.group.size}건{r.group.merged ? <span style={{ color: "var(--bad)" }}> · 사이트 {r.group.sites.join("·")} 병합</span> : null}</div>}</> : r.kind === "candidate" ? "해당 없음" : "Alertmanager 에 도착하지 않음"}</div></div></div>
        <div className="step">{ic(r.received_at ? (r.class === "rerouted" ? "bad" : "ok") : r.kind === "candidate" ? "off" : "warn")}<div><div className="tt">webhook 수신 (실측)</div><div className="dd">
          {r.received_at ? <>{dateTime(r.received_at)} · <span className="mono">{r.deliveries.find((d) => d.status === "firing")?.receiver}</span> ({ago(r.received_at)})</> : r.kind === "candidate" ? "해당 없음" : t.stages.webhook.configured ? "수신 기록 없음 — 수신 미확인" : "기록기 미설정 — 수신 여부 확인 불가"}</div></div></div>
      </div>

      {keys.length > 0 && <>
        <div className="sec-t">라벨 비교 {r.kind === "alert" ? "(Prometheus → Alertmanager)" : "(원본 시계열)"}</div>
        <table className="tbl dense" style={{ tableLayout: "fixed" }}>
          <thead><tr><th style={{ width: 110 }}>라벨</th><th>Prometheus</th>{r.kind === "alert" && <th>Alertmanager</th>}</tr></thead>
          <tbody>{keys.map((k) => {
            const a = promL[k], b = amL[k];
            const diff = r.kind === "alert" && r.labels_am && a !== b;
            return <tr key={k}><td className="mono muted ellip" title={k}>{k}</td><td className="mono ellip" title={a}>{a ?? <span className="muted">∅</span>}</td>
              {r.kind === "alert" && <td className="mono ellip" style={{ color: diff ? "var(--warn)" : undefined }}>{r.labels_am ? (b ?? <span style={{ color: "var(--bad)" }}>삭제됨</span>) : <span className="muted">—</span>}</td>}</tr>;
          })}</tbody>
        </table>
      </>}

      <div className="sec-t">이벤트 타임라인</div>
      {events.length ? (
        <div className="stepper">
          {events.slice(0, 20).map((e, i) => (
            <div key={i} className="step"><span className="ic" style={{ width: 22 }}><span className="dot info" /></span>
              <div><div className="hs"><span className="tt" style={{ fontSize: 12.5 }}>{e.text}</span><span className="ml-auto mono note">{mdTime(e.ts)}</span></div>
                <div className="dd"><span className="tag neutral" style={{ height: 18, fontSize: 11 }}>{e.src}</span> <span className="mono" style={{ fontSize: 11.5 }}>{e.extra}</span></div></div></div>
          ))}
        </div>
      ) : <Empty title="기록된 이벤트가 없습니다">콘솔이 켜진 뒤의 상태 변화만 기록됩니다</Empty>}
    </div>
  );
}
