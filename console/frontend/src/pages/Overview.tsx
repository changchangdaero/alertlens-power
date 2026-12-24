import { useMemo, useState } from "react";
import { AlertOctagon, AlertTriangle, ArrowRight, BellRing, CheckCircle2, Server } from "lucide-react";
import { api } from "../api/client";
import type { Device, Overview as OV, SeriesResp, Trace, Meta } from "../api/types";
import { go, useApp, usePoll } from "../hooks/useApp";
import { useSize } from "../hooks/useSize";
import { PageHead } from "../components/layout/Shell";
import { Async, DataTable, Dot, Empty, ErrorState, Kpi, Loading, Meter, Panel, Seg, Source, Tag } from "../components/ui";
import { TimeSeries } from "../components/charts/TimeSeries";
import { ago, int, num, time } from "../lib/format";
import { TRACE_CLASS, consTone, levelText, levelTone, sevText, sevTone, shortSite, siteName } from "../lib/status";

const FAM_ORDER = ["panel", "ups", "pdu"];

export default function Overview() {
  const { meta, range } = useApp();
  const ov = usePoll(() => api.overview(), []);
  const tr = usePoll(() => api.trace(), []);
  const se = usePoll(() => api.series(range), [range]);
  const [site, setSite] = useState<string>(() => sessionStorage.getItem("al.site") || "");
  const pick = (s: string) => { sessionStorage.setItem("al.site", s); setSite(s); };
  const inSite = (s?: string | null) => !site || s === site;

  const devs = useMemo(() => (ov.data?.devices || []).filter((d) => inSite(d.site)), [ov.data, site]);
  const k = useMemo(() => {
    const n = (f: (d: Device) => boolean) => devs.filter(f).length;
    return {
      total: devs.length, normal: n((d) => d.level === "normal" && !d.unidentified),
      warn: n((d) => d.level === "warning"), crit: n((d) => d.level === "critical"),
      comm: n((d) => d.level === "stale" || d.unidentified),
      integ: n((d) => d.consistency.sev === "bad") + (ov.data?.group_issues || []).filter((g: any) => g.members.some((m: any) => inSite(m.site))).length,
    };
  }, [devs, ov.data]);
  const firing = (tr.data?.rows || []).filter((r) => r.kind === "alert" && r.state === "firing" && inSite(r.site)).length;
  const pending = (tr.data?.rows || []).filter((r) => r.kind === "alert" && r.state === "pending" && inSite(r.site)).length;
  const famCount = Object.entries(meta.families).map(([fk, f]) => `${f.name} ${devs.filter((d) => d.family === fk).length}`).join(" · ");
  const pct = (n: number) => (k.total ? `${((n / k.total) * 100).toFixed(1)}%` : "—");
  const promDown = !!ov.data && !ov.data.sources.prometheus;
  const amDown = !!ov.data && !ov.data.sources.alertmanager;
  const kv = (v: number) => (!ov.data || promDown ? "—" : int(v));
  const down = "Prometheus 연결 실패 · 확인 불가";

  return (
    <div className="page fit">
      <PageHead title="통합 관제" desc="UPS · PDU · 분전반의 계측 상태와 경보가 담당자에게 전달되는 경로를 함께 감시합니다."
        tools={<>
          <span className="basis">기준 <b>{ov.data ? time(ov.data.ts) : "—"}</b> KST · Prometheus 즉시 쿼리</span>
          <Seg value={site} onChange={pick} options={[["", "전체 사이트"], ...Object.entries(meta.sites).map(([c, s]) => [c, s.name] as [string, string])]} />
        </>} />

      {ov.error && !ov.data && <div className="banner"><AlertTriangle size={16} />Prometheus 또는 콘솔 서버에서 값을 읽지 못했습니다: {ov.error}</div>}
      {(promDown || amDown) && <div className="banner"><AlertTriangle size={16} /><span><b>{[promDown && "Prometheus", amDown && "Alertmanager"].filter(Boolean).join(" · ")} 에 연결할 수 없습니다.</b> 아래 값은 실제 설비·경보 상태가 아니며 '확인 불가'로 표시합니다. — {ov.data!.errors[0]}</span></div>}
      {ov.data && !promDown && !amDown && ov.data.errors.length > 0 && <div className="banner warn"><AlertTriangle size={16} />일부 값을 읽지 못했습니다 — {ov.data.errors.slice(0, 2).join(" / ")}</div>}

      <div className="kpis">
        <Kpi label="전체 설비" icon={<Server size={16} strokeWidth={1.8} />} value={kv(k.total)} unit="대" sub={promDown ? down : k.comm ? `${famCount} · 수집·식별 이상 ${k.comm}대` : famCount} />
        <Kpi label="정상 운전" icon={<CheckCircle2 size={16} strokeWidth={1.8} color="var(--ok)" />} value={kv(k.normal)} unit={promDown ? "대" : `대 (${pct(k.normal)})`} sub={promDown ? down : "임계치 이내 · 경보 없음"} />
        <Kpi label="경고" tone={k.warn && !promDown ? "warn" : ""} icon={<AlertTriangle size={16} strokeWidth={1.8} color={k.warn ? "var(--warn)" : undefined} />} value={kv(k.warn)} unit="대" sub={promDown ? down : "임계치 초과 · 경고 등급"} />
        <Kpi label="위험" tone={k.crit && !promDown ? "bad" : ""} icon={<AlertOctagon size={16} strokeWidth={1.8} color={k.crit ? "var(--bad)" : undefined} />} value={kv(k.crit)} unit="대" sub={promDown ? down : "임계치 초과 · 위험 등급"} />
        <Kpi label="활성 경보" icon={<BellRing size={16} strokeWidth={1.8} />} value={tr.data && tr.data.sources.prometheus ? int(firing) : "—"} unit="건"
          sub={promDown ? down : <>대기 {pending}건 · <span style={{ color: k.integ ? "var(--bad)" : undefined }}>경보 정합성 이상 {amDown ? "확인 불가" : `${k.integ}건`}</span></>} />
      </div>

      <div className="g fill" style={{ gridTemplateRows: "minmax(0, 1.22fr) minmax(0, 1fr)" }}>
        <Panel className="s8" title="사이트별 설비 상태" sub="계측값 · 경보 · 실제 수신처를 설비 단위로 대조"
          source={<Source>Prometheus · Alertmanager</Source>} flush scroll
          footer={<><span>행을 누르면 설비 모니터링에서 상세를 엽니다</span><span className="ml-auto">임계치 눈금: 경보 규칙과 같은 값 (config.json families)</span></>}>
          <Async {...ov} rows={6}>{(d) => d.sources.prometheus ? <SiteBoard ov={d} meta={meta} site={site} /> : <ErrorState title="Prometheus 에 연결할 수 없어 설비 상태를 확인할 수 없습니다" detail={d.errors[0]} />}</Async>
        </Panel>
        <Panel className="s4" title="최근 알람" sub="Prometheus 경보 · AlertLens 판정" flush scroll
          source={<Source>/api/v1/alerts + /api/v2/alerts</Source>}
          footer={<><span>{tr.data ? `${time(tr.data.ts)} 기준` : ""}</span><a className="ml-auto" href="#/alerts">경보 분석에서 보기 <ArrowRight size={12} style={{ verticalAlign: -2 }} /></a></>}>
          <div className="alarm-wrap"><Async {...tr} rows={6}>{(t) => t.sources.prometheus ? <RecentAlarms trace={t} meta={meta} inSite={inSite} /> : <ErrorState title="Prometheus 경보를 읽지 못했습니다" detail={t.errors[0]} />}</Async></div>
        </Panel>

        <Panel className="s4" title="사이트 요약" source={<Source>즉시 쿼리</Source>} flush scroll>
          <Async {...ov}>{(d) => d.sources.prometheus ? <SiteSummary ov={d} meta={meta} site={site} /> : <ErrorState title="확인 불가" detail="Prometheus 연결 실패" />}</Async>
        </Panel>
        <Panel className="s5" title="UPS 잔량 · PDU 부하 추이" sub={`${range.replace("m", "분").replace("h", "시간")} · query_range`} source={<Source>Prometheus</Source>} bodyClass="" >
          <Trends se={se.data} error={se.error} loading={se.loading} inSite={inSite} meta={meta} />
        </Panel>
        <Panel className="s3" title="감시 경로 상태" sub="수집 → 평가 → 전달" source={<Source>실측</Source>}>
          <Async {...tr}>{(t) => <PathStatus trace={t} integ={k.integ} />}</Async>
        </Panel>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 사이트별 설비 상태
function SiteBoard({ ov, meta, site }: { ov: OV; meta: Meta; site: string }) {
  const codes = Object.keys(meta.sites).filter((c) => !site || c === site);
  const unknown = ov.devices.filter((d) => !d.site);
  if (unknown.length && !site) codes.push("?");
  if (!ov.devices.length) return <Empty title="수집된 설비가 없습니다">Prometheus 수집 대상과 config.json 의 families 설정을 확인하세요</Empty>;
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${codes.length}, minmax(0, 1fr))`, height: "100%" }}>
      {codes.map((code, i) => {
        const list = ov.devices.filter((d) => (d.site || "?") === code);
        const worst = list.some((d) => d.level === "critical" || d.consistency.sev === "bad") ? "bad" : list.some((d) => d.level === "warning" || d.unidentified || d.level === "stale") ? "warn" : "ok";
        return (
          <div key={code} className="site-col" style={{ borderLeft: i ? "1px solid var(--border)" : undefined, minWidth: 0, display: "flex", flexDirection: "column" }}>
            <div className="hs" style={{ padding: "10px 16px", borderBottom: "1px solid var(--grid-line)" }}>
              <Dot tone={worst as any} />
              <b style={{ fontSize: 14, fontWeight: 600 }}>{code === "?" ? "사이트 미상" : siteName(meta, code)}</b>
              <span className="mono" style={{ color: "var(--text-3)", fontSize: 11 }}>{code === "?" ? "site 라벨 없음" : `site=${code}`}</span>
              <span className="ml-auto note">{list.length}대</span>
            </div>
            <div style={{ padding: "4px 0 8px" }}>
              {FAM_ORDER.filter((fk) => list.some((d) => d.family === fk)).map((fk) => (
                <div key={fk}>
                  <div style={{ padding: "8px 16px 2px", fontSize: 11, color: "var(--text-3)", fontWeight: 500 }}>{meta.families[fk].name} · {meta.families[fk].metric_name} ({meta.families[fk].unit}) · 임계 {meta.families[fk].threshold.op} {meta.families[fk].threshold.value}</div>
                  {list.filter((d) => d.family === fk).map((d) => <DeviceRow key={d.key} d={d} />)}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function DeviceRow({ d }: { d: Device }) {
  const c = d.consistency;
  const detail = d.level === "stale" ? "최근 10분 안에 수집되던 시계열이 사라짐"
    : [d.phases.length > 1 ? d.phases.map((p) => `${p.phase} ${num(p.value)}`).join(" · ") + " %" : null,
       d.current_a != null ? `${num(d.current_a)} / ${num(d.rated_a, 0)} A${d.phases.length > 1 ? " (최대상)" : ""}` : null,
       d.site_from && d.site_from !== "site" ? `site ← ${d.site_from}` : null,
       `기대 수신처 ${d.expected_receiver || "—"}`].filter(Boolean).join("  ·  ");
  const rcv = d.receivers.length ? `→ ${d.receivers.join(", ")}` : "수신 없음";
  const issue = ["missing", "misrouted", "unidentified", "stale"].includes(c.code);
  const alertTag = d.alert ? <Tag tone={d.alert.state === "firing" ? sevTone(d.alert.severity) : "info"}>{d.alert.state === "firing" ? `${sevText(d.alert.severity)} 발생` : "평가 대기"}</Tag> : null;
  return (
    <div onClick={() => go(`equipment?site=${d.site || "?"}&d=${encodeURIComponent(d.key)}`)} role="button" tabIndex={0}
      title={`${d.id} · ${levelText(d)} · ${c.text}${c.detail ? " — " + c.detail : ""}`}
      className="dev-row">
      <Dot tone={levelTone(d)} />
      <span className="mono ellip" style={{ fontWeight: 600, fontSize: 12.5 }}>{d.id}</span>
      {d.level === "stale" ? <span className="note">마지막 값 {num(d.last_value)}{d.unit} · 수집 끊김</span> : <Meter value={d.value} threshold={d.threshold} max={d.family === "ups" ? 100 : 110} unit={d.unit} />}
      <span className="mono ellip rcv" style={{ fontSize: 12, color: c.code === "misrouted" ? "var(--bad)" : d.receivers.length ? "var(--text)" : "var(--text-3)" }} title="Alertmanager 실제 수신처">{rcv}</span>
      <span style={{ justifySelf: "end" }}>{issue ? <Tag tone={consTone(c.code)}>{c.text}</Tag> : alertTag || <span className="note">경보 없음</span>}</span>
      <span />
      <span className="ellip detail" style={{ fontSize: 11.5, color: "var(--text-3)" }}><span className="rcv-n" style={{ color: c.code === "misrouted" ? "var(--bad)" : "var(--text-2)" }}>{rcv}  ·  </span>{detail}</span>
    </div>
  );
}

// ---------------------------------------------------------------- 최근 알람
function RecentAlarms({ trace, meta, inSite }: { trace: Trace; meta: Meta; inSite: (s?: string | null) => boolean }) {
  const rows = trace.rows.filter((r) => inSite(r.site)).sort((a, b) => (b.kind === "candidate" ? 1 : 0) - (a.kind === "candidate" ? 1 : 0) || (b.since || 0) - (a.since || 0));
  return (
    <DataTable dense rows={rows} rowKey={(r) => (r.id || "c") + r.equipment_id} onRow={(r) => go(`alerts?id=${encodeURIComponent(r.id || "cand:" + r.equipment_id)}`)} empty="활성 경보가 없습니다"
      cols={[
        { key: "t", head: "발생", render: (r) => <span className="mono muted">{r.since ? time(r.since) : "—"}</span> },
        { key: "s", head: "등급", render: (r) => <Tag tone={sevTone(r.severity)}>{sevText(r.severity)}</Tag> },
        { key: "e", head: "설비", render: (r) => <span><span className="id">{r.equipment_id}</span><span className="muted" style={{ fontSize: 11, marginLeft: 6 }}>{shortSite(meta, r.site)}</span></span> },
        { key: "a", head: "경보", className: "col-alert", render: (r) => <span className="mono ellip" style={{ display: "inline-block", maxWidth: 130, fontSize: 12 }}>{r.alertname}</span> },
        { key: "c", head: "구분", align: "r", render: (r) => <Tag tone={TRACE_CLASS[r.class]?.tone || "neutral"} title={TRACE_CLASS[r.class]?.desc}>{r.class_text}</Tag> },
      ]} />
  );
}

// ---------------------------------------------------------------- 사이트 요약 (항목 × 사이트)
function SiteSummary({ ov, meta, site }: { ov: OV; meta: Meta; site: string }) {
  const sites = ov.sites.filter((s) => (!site || s.code === site) && (s.total || s.code !== "?"));
  const agg = sites.map((s) => {
    const list = ov.devices.filter((d) => (d.site || "?") === s.code);
    const loads = list.filter((d) => d.family !== "ups" && d.value != null).map((d) => d.value!);
    const ups = list.filter((d) => d.family === "ups" && d.value != null).map((d) => d.value!);
    return { s, maxLoad: loads.length ? Math.max(...loads) : null, upsMin: ups.length ? Math.min(...ups) : null };
  });
  const thrU = meta.families.ups?.threshold;
  const C = (v: React.ReactNode, color?: string) => <span style={{ color }}>{v}</span>;
  const rows: { k: string; h: string; f: (x: (typeof agg)[number]) => React.ReactNode }[] = [
    { k: "t", h: "감시 설비", f: (x) => <>{x.s.total}<span className="unit">대</span></> },
    { k: "o", h: "정상 · 경고 · 위험", f: (x) => <>{C(x.s.normal, "var(--ok)")} · {C(x.s.warning, x.s.warning ? "var(--warn)" : "var(--text-3)")} · {C(x.s.critical, x.s.critical ? "var(--bad)" : "var(--text-3)")}</> },
    { k: "c", h: "수집 · 식별 이상", f: (x) => C(x.s.stale, x.s.stale ? "var(--warn)" : "var(--text-3)") },
    { k: "a", h: "분전반 전류 합계", f: (x) => x.s.current_a ? <>{num(x.s.current_a)}<span className="unit">A</span></> : "—" },
    { k: "m", h: "최대 부하율", f: (x) => x.maxLoad == null ? "—" : <>{num(x.maxLoad)}<span className="unit">%</span></> },
    { k: "u", h: "UPS 최소 잔량", f: (x) => x.upsMin == null ? "—" : C(<>{num(x.upsMin)}<span className="unit">%</span></>, thrU && x.upsMin < thrU.value ? "var(--bad)" : undefined) },
    { k: "i", h: "경보 정합성 이상", f: (x) => x.s.issues ? C(`${x.s.issues}건`, "var(--bad)") : C("0건", "var(--text-3)") },
    { k: "r", h: "실제 수신처", f: (x) => <span className="mono" style={{ fontSize: 11.5, whiteSpace: "normal", display: "inline-block", maxWidth: 170 }}>{x.s.receivers.join(", ") || "—"}</span> },
  ];
  return (
    <table className="tbl dense">
      <thead><tr><th>항목</th>{agg.map((x) => <th key={x.s.code} className="r">{x.s.code === "?" ? "미상" : shortSite(meta, x.s.code)}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r.k}><td className="muted">{r.h}</td>{agg.map((x) => <td key={x.s.code} className="r">{r.f(x)}</td>)}</tr>)}</tbody>
    </table>
  );
}

// ---------------------------------------------------------------- 추이
function Trends({ se, error, loading, inSite, meta }: { se: SeriesResp | null; error: string | null; loading: boolean; inSite: (s?: string | null) => boolean; meta: Meta }) {
  const [ref, size] = useSize<HTMLDivElement>();
  if (!se) return <div ref={ref} style={{ height: "100%" }}>{error ? <ErrorState detail={error} /> : loading ? <Loading /> : <Empty />}</div>;
  const pick = (fk: string) => (se.families[fk]?.series || []).filter((s) => inSite(s.site) || !s.site)
    .filter((s) => s.values.length && s.values[s.values.length - 1][0] > se.end - 600)   // 현재 수집 중인 계열만 (종료 계열은 설비 화면에서 확인)
    .map((s) => ({ name: s.name.replace(/ team=\S+| \(\S+\)/g, ""), values: s.values }));
  const ups = pick("ups"), pdu = pick("pdu");
  const thrU = meta.families.ups?.threshold, thrD = meta.families.pdu?.threshold;
  const h = Math.max(100, size.h - 22 - 30);
  if (se.errors.length && !ups.length && !pdu.length) return <div ref={ref} style={{ height: "100%" }}><ErrorState title="시계열을 읽지 못했습니다" detail={se.errors[0]} /></div>;
  return (
    <div ref={ref} style={{ height: "100%", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
      {size.h > 0 && <>
        <div style={{ minWidth: 0 }}>
          <div className="axis-note">UPS 배터리 잔량 (%) · 임계 {thrU.op} {thrU.value}% 위험</div>
          {ups.length ? <TimeSeries series={ups} unit="%" height={h} yMin={0} yMax={100} xMin={se.start} xMax={se.end} thresholds={[{ ...thrU, label: `${thrU.value}%` }]} annotations={se.annotations} stat="min" /> : <Empty title="UPS 시계열 없음" />}
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="axis-note">PDU 출력 부하율 (%) · 임계 {thrD.op} {thrD.value}% 경고</div>
          {pdu.length ? <TimeSeries series={pdu} unit="%" height={h} yMin={0} yMax={110} xMin={se.start} xMax={se.end} thresholds={[{ ...thrD, label: `${thrD.value}%` }]} annotations={se.annotations} /> : <Empty title="PDU 시계열 없음" />}
        </div>
      </>}
    </div>
  );
}

// ---------------------------------------------------------------- 감시 경로 상태
function PathStatus({ trace, integ }: { trace: Trace; integ: number }) {
  const s = trace.stages;
  const lag = s.collect.last ? Date.now() / 1000 - s.collect.last : null;
  const collectTone = !s.collect.ok || !s.collect.targets ? "bad" : s.collect.up < s.collect.targets ? "warn" : lag != null && lag > 60 ? "warn" : "ok";
  const steps = [
    { t: "수집", tone: collectTone, tag: !s.collect.ok ? "확인 불가" : !s.collect.targets ? "대상 없음" : s.collect.up < s.collect.targets ? "일부 실패" : lag != null && lag > 60 ? "지연" : "정상",
      d: !s.collect.ok ? "Prometheus /api/v1/targets 응답 없음" : `수집 대상 ${s.collect.up}/${s.collect.targets} 정상 · 마지막 ${s.collect.last ? ago(s.collect.last) : "—"}` },
    { t: "규칙 평가", tone: !s.evaluate.ok ? "bad" : s.evaluate.candidates ? "bad" : "ok", tag: !s.evaluate.ok ? "확인 불가" : s.evaluate.candidates ? `미발생 후보 ${s.evaluate.candidates}` : "정상",
      d: !s.evaluate.ok ? "Prometheus /api/v1/alerts 응답 없음" : `발생 ${s.evaluate.firing} · 대기 ${s.evaluate.pending}` },
    { t: "Alertmanager", tone: !s.alertmanager.ok ? "bad" : s.alertmanager.merged ? "bad" : "ok", tag: !s.alertmanager.ok ? "확인 불가" : s.alertmanager.merged ? `병합 ${s.alertmanager.merged}` : "정상",
      d: !s.alertmanager.ok ? "Alertmanager /api/v2/alerts 응답 없음" : `활성 경보 ${s.alertmanager.active} · 알림 묶음 ${s.alertmanager.groups}` },
    { t: "webhook 수신", tone: !s.webhook.configured ? "neutral" : !s.webhook.ok ? "bad" : s.webhook.records_1h === 0 && s.evaluate.firing ? "warn" : "ok",
      tag: !s.webhook.configured ? "미설정" : !s.webhook.ok ? "연결 실패" : s.webhook.records_1h === 0 && s.evaluate.firing ? "최근 기록 없음" : "수신 중",
      d: !s.webhook.configured ? "config.json recorder_url 미설정" : s.webhook.ok ? `최근 1시간 ${s.webhook.records_1h}건 · 마지막 ${s.webhook.last ? time(s.webhook.last) : "—"}` : s.webhook.error || "" },
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div className="stepper">
        {steps.map((x, i) => (
          <div key={x.t} className="step">
            <span className={`ic ${x.tone === "neutral" ? "off" : x.tone}`} style={{ fontSize: 11, fontWeight: 600 }}>{i + 1}</span>
            <div><div className="hs"><span className="tt">{x.t}</span><span className="ml-auto"><Tag tone={x.tone as any}>{x.tag}</Tag></span></div><div className="dd">{x.d}</div></div>
          </div>
        ))}
      </div>
      <div className="hs" style={{ marginTop: "auto", paddingTop: 10, borderTop: "1px solid var(--grid-line)", fontSize: 12 }}>
        <span className="k">경보 정합성 이상</span>
        {trace.sources.prometheus && trace.sources.alertmanager ? <b style={{ color: integ ? "var(--bad)" : "var(--ok)", marginLeft: 4 }}>{integ}건</b> : <b style={{ color: "var(--bad)", marginLeft: 4 }}>확인 불가</b>}
        <a className="ml-auto" href="#/alerts">상세 <ArrowRight size={12} style={{ verticalAlign: -2 }} /></a>
      </div>
    </div>
  );
}
