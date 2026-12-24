import { ExternalLink } from "lucide-react";
import { api } from "../api/client";
import { useApp, usePoll } from "../hooks/useApp";
import { PageHead } from "../components/layout/Shell";
import { Async, DataTable, Dot, Panel, Source, Tag } from "../components/ui";
import { ago, int, mdTime, num } from "../lib/format";

export default function Collection() {
  const { meta } = useApp();
  const s = usePoll(() => api.system(), []);
  const conn = (x: any) => x?.ok === true ? <Tag tone="ok">연결</Tag> : x?.ok === null ? <Tag tone="neutral">미설정</Tag> : <Tag tone="bad" title={x?.error}>연결 실패</Tag>;
  return (
    <div className="page">
      <PageHead title="데이터 수집 상태" desc="데이터 소스 연결, Prometheus 수집 대상(scrape target), 경보 규칙 평가 상태를 확인합니다." />
      <Async {...s}>{(d) => {
        const pr = d.prom || {}, rt = pr.runtime || {}, head = pr.tsdb?.headStats || {}, am = d.am || {}, hl = d.health || {};
        const targets = Array.isArray(d.targets) ? d.targets : [];
        const rules = Array.isArray(d.rules) ? d.rules : [];
        return <>
          <div className="g">
            <Panel className="s4" title="Prometheus" sub={meta.endpoints.prometheus} actions={conn(hl.prometheus)}
              footer={<a href={meta.links.prometheus_ui} target="_blank" rel="noreferrer">Prometheus 열기 <ExternalLink size={11} style={{ verticalAlign: -1 }} /></a>}>
              <dl className="dl">
                <dt>버전</dt><dd className="mono">{pr.build?.version || hl.prometheus?.version || "—"}</dd>
                <dt>시작 시각</dt><dd>{rt.startTime ? `${mdTime(rt.startTime)} (${ago(rt.startTime)})` : "—"}</dd>
                <dt>설정 적용</dt><dd>{rt.lastConfigTime ? mdTime(rt.lastConfigTime) : "—"} {rt.reloadConfigSuccess === false ? <Tag tone="bad">실패</Tag> : rt.reloadConfigSuccess ? <Tag tone="ok">성공</Tag> : null}</dd>
                <dt>헤드 시계열</dt><dd className="mono">{head.numSeries != null ? int(head.numSeries) : "—"}</dd>
                <dt>보존 기간</dt><dd className="mono">{rt.storageRetention || "—"}</dd>
                <dt>응답 시간</dt><dd className="mono">{hl.prometheus?.latency_ms != null ? `${hl.prometheus.latency_ms} ms` : "—"}</dd>
              </dl>
            </Panel>
            <Panel className="s4" title="Alertmanager" sub={meta.endpoints.alertmanager} actions={conn(hl.alertmanager)}
              footer={<a href={meta.links.alertmanager_ui} target="_blank" rel="noreferrer">Alertmanager 열기 <ExternalLink size={11} style={{ verticalAlign: -1 }} /></a>}>
              <dl className="dl">
                <dt>버전</dt><dd className="mono">{am.versionInfo?.version || "—"}</dd>
                <dt>시작 시각</dt><dd>{am.uptime ? `${mdTime(am.uptime)} (${ago(am.uptime)})` : "—"}</dd>
                <dt>클러스터</dt><dd className="mono">{am.cluster?.status || "—"}</dd>
                <dt>설정 줄 수</dt><dd className="mono">{am.config_lines != null ? int(am.config_lines) : "—"}</dd>
                <dt>묶음 기준</dt><dd className="mono">{meta.group_by.join(", ")}</dd>
                <dt>응답 시간</dt><dd className="mono">{hl.alertmanager?.latency_ms != null ? `${hl.alertmanager.latency_ms} ms` : "—"}</dd>
              </dl>
            </Panel>
            <Panel className="s4" title="webhook 기록기 · 콘솔" sub={meta.endpoints.recorder || "recorder_url 미설정"} actions={conn(hl.recorder)}
              footer={meta.links.grafana ? <a href={meta.links.grafana} target="_blank" rel="noreferrer">Grafana 대시보드 열기 <ExternalLink size={11} style={{ verticalAlign: -1 }} /></a> : <span>Grafana 링크는 config.json grafana_url 로 지정</span>}>
              <dl className="dl">
                <dt>기록기 수신</dt><dd>{hl.recorder?.records != null ? `${int(hl.recorder.records)}건` : "—"}</dd>
                <dt>콘솔 버전</dt><dd className="mono">{meta.version}</dd>
                <dt>변경 감지 주기</dt><dd>{meta.poll_seconds}초</dd>
                <dt>감시 유형</dt><dd>{Object.values(meta.families).map((f) => f.name).join(" · ")}</dd>
                <dt>담당 수신처</dt><dd className="mono" style={{ fontSize: 12 }}>{Object.keys(meta.receivers).join(", ")}</dd>
              </dl>
            </Panel>
          </div>
          <Panel title="수집 대상" sub="/api/v1/targets" flush source={<Source>Prometheus</Source>}>
            <DataTable rows={targets} rowKey={(t: any) => t.url} empty="수집 대상이 없습니다"
              rowClass={(t: any) => (t.health !== "up" ? "row-bad" : "")}
              cols={[
                { key: "h", head: "", width: 24, render: (t: any) => <Dot tone={t.health === "up" ? "ok" : "bad"} /> },
                { key: "j", head: "job", render: (t: any) => <span className="id">{t.job}</span> },
                { key: "i", head: "instance", render: (t: any) => <span className="mono">{t.instance}</span> },
                { key: "u", head: "수집 URL", render: (t: any) => <span className="mono muted" style={{ fontSize: 12 }}>{t.url}</span> },
                { key: "s", head: "상태", render: (t: any) => <Tag tone={t.health === "up" ? "ok" : "bad"}>{t.health === "up" ? "정상" : t.health === "down" ? "실패" : t.health}</Tag> },
                { key: "iv", head: "주기", align: "r", render: (t: any) => <span className="mono">{t.interval || "—"}</span> },
                { key: "l", head: "마지막 수집", align: "r", render: (t: any) => <span className="mono">{t.lastScrape ? ago(t.lastScrape) : "—"}</span> },
                { key: "d", head: "수집 시간", align: "r", render: (t: any) => <span className="mono">{t.duration != null ? `${num(t.duration * 1000, 1)} ms` : "—"}</span> },
                { key: "e", head: "오류", render: (t: any) => t.error ? <span style={{ color: "var(--bad)" }}>{t.error}</span> : <span className="muted">—</span> },
              ]} />
          </Panel>
          <Panel title="경보 규칙 평가" sub="/api/v1/rules" flush source={<Source>Prometheus</Source>}>
            <DataTable rows={rules} rowKey={(r: any) => r.name} empty="경보 규칙이 없습니다"
              cols={[
                { key: "n", head: "규칙", render: (r: any) => <span className="id">{r.name}</span> },
                { key: "q", head: "식", render: (r: any) => <code style={{ fontSize: 11.5, color: "var(--text-2)" }}>{r.query}</code> },
                { key: "f", head: "for", align: "r", render: (r: any) => <span className="mono">{r.duration}s</span> },
                { key: "s", head: "상태", render: (r: any) => <Tag tone={r.state === "firing" ? "warn" : r.state === "pending" ? "info" : "neutral"}>{{ firing: "발생", pending: "대기", inactive: "비활성" }[r.state as string] || r.state}</Tag> },
                { key: "h", head: "점검", render: (r: any) => r.health === "ok" ? <Tag tone="ok">정상</Tag> : <Tag tone="bad" title={r.lastError}>{r.health}</Tag> },
                { key: "e", head: "마지막 평가", align: "r", render: (r: any) => <span className="mono">{r.lastEvaluation ? ago(r.lastEvaluation) : "—"}</span> },
                { key: "t", head: "평가 시간", align: "r", render: (r: any) => <span className="mono">{num((r.evaluationTime || 0) * 1000, 3)} ms</span> },
                { key: "a", head: "경보 수", align: "r", render: (r: any) => int(r.alerts) },
              ]} />
          </Panel>
        </>;
      }}</Async>
    </div>
  );
}
