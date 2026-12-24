import { useEffect, useState } from "react";
import { ExternalLink, FileSearch } from "lucide-react";
import { api } from "../api/client";
import type { Report, ReportRule, Review } from "../api/types";
import { usePoll } from "../hooks/useApp";
import { PageHead } from "../components/layout/Shell";
import { DemoBadge, Diff, Empty, ErrorState, Lbl, Loading, Panel, Source, Tag } from "../components/ui";
import { mdTime, time } from "../lib/format";

// 보고서 원문에 섞인 UTC 시각(…Z)을 KST 로 바꿔 표기한다
const kstify = (s: string) => s.replace(/(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z)/g, (m) => `${time(m)} KST`);
import { MOCK_INTENT, VERDICT_TEXT, type IntentItem } from "../mock/llmIntent";

// 보고서 단계(5) → 화면 비교 단계(4)
const STAGE_ROW: Record<string, number> = { "수집": 0, "규칙": 1, "보내기 직전": 2, "묶기": 2, "보내기": 3 };
const ROWS = ["수집 · 시계열 매칭", "평가 · Prometheus 경보", "Alertmanager · 수신처 · 묶음", "webhook · 실제 수신"];

export default function Impact({ args }: { args: string[] }) {
  const list = usePoll(() => api.reports(), []);
  const [sel, setSel] = useState<string | null>(args[0] || null);
  const [rep, setRep] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (!sel && list.data?.reports.length) setSel(list.data.reports[0].id); }, [list.data]);
  useEffect(() => {
    if (!sel) return;
    setRep(null); setErr(null);
    api.report(sel).then(setRep).catch((e) => setErr(e.message));
    history.replaceState(null, "", `#/impact/${encodeURIComponent(sel)}`);
  }, [sel]);

  return (
    <div className="page">
      <PageHead title="설정 변경 영향 분석" desc="같은 이상 입력에서 설정 변경 전후 스냅샷을 비교한 alertlens.py 보고서를 단계별로 정리합니다." />
      <div className="split">
        <Panel title="시나리오" sub={list.data ? `${list.data.reports.length}건` : ""} flush source={<Source>보고서</Source>}>
          {list.data ? (list.data.reports.length ? list.data.reports.map((r) => (
            <a key={r.id} className={`list-i ${r.id === sel ? "on" : ""}`} onClick={() => setSel(r.id)}>
              <div className="t">{r.title_ko}</div>
              <div className="m">{r.meta?.before} → {r.meta?.after} · {(r.meta?.after_ts || "").replace("T", " ").slice(5, 16)}</div>
              <div className="chips">
                <Tag tone={r.summary?.defects ? "bad" : "ok"}>결함 후보 {r.summary?.defects ?? 0}</Tag>
                <Tag tone="neutral">최초 관측: {r.summary?.stage || "—"}</Tag>
              </div>
            </a>)) : <Empty title="보고서가 없습니다">config.json 의 reports_dir 에 alertlens.py 보고서를 두세요</Empty>)
            : list.error ? <ErrorState detail={list.error} /> : <Loading />}
        </Panel>
        <div className="col">
          {err && <ErrorState detail={err} />}
          {!rep && !err && <Panel title="보고서"><Loading rows={6} /></Panel>}
          {rep && <ReportView rep={rep} />}
        </div>
      </div>
    </div>
  );
}

function ReportView({ rep }: { rep: Report }) {
  const s = rep.summary;
  const changed = rep.rules;
  const intent = MOCK_INTENT[rep.id];
  return (
    <>
      <section className="panel">
        <div className="panel-b">
          <div className="hs">
            <FileSearch size={18} strokeWidth={1.8} color="var(--text-2)" />
            <b style={{ fontSize: 16, fontWeight: 600 }}>{rep.title_ko}</b>
            <span className="ml-auto hs"><Source>보고서 · {rep.file} · 실측 재현</Source>
              <a className="btn sm" href={`/reports/${encodeURIComponent(rep.file)}`} target="_blank" rel="noreferrer"><ExternalLink size={13} />원본 보고서</a></span>
          </div>
          <div className="g" style={{ marginTop: 14, rowGap: 8 }}>
            <dl className="dl s6" style={{ gridTemplateColumns: "110px 1fr" }}>
              <dt>변경 전 스냅샷</dt><dd className="mono">{rep.meta.before} · {(rep.meta.before_ts || "").replace("T", " ")} KST</dd>
              <dt>변경 후 스냅샷</dt><dd className="mono">{rep.meta.after} · {(rep.meta.after_ts || "").replace("T", " ")} KST</dd>
              <dt>기대 조건</dt><dd className="mono">{rep.meta.expectations || "—"}</dd>
            </dl>
            <div className="s6" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12 }}>
              <Stat k="변화가 관측된 규칙" v={`${s.changed ?? "—"} / ${s.total ?? "—"}`} />
              <Stat k="결함 후보" v={String(s.defects ?? 0)} tone={s.defects ? "var(--bad)" : undefined} />
              <Stat k="최초 관측 단계" v={s.stage || "—"} note="원인 확정 아님" />
            </div>
          </div>
        </div>
      </section>

      <Panel title="Before / After 비교" sub="결정적 비교 결과 · 같은 이상 입력을 유지한 상태에서 수집 → 평가 → 전달 단계별 관측" source={<Source>보고서 (실측)</Source>} flush
        footer={<span><Tag tone="info">최초 관측</Tag> 은 차이가 처음 보인 단계입니다. 근본 원인을 확정한 것이 아니며, 이후 단계의 차이는 앞 단계 변화의 영향일 수 있습니다.</span>}>
        {changed.length ? changed.map((r) => <RuleCompare key={r.name} r={r} />) : <Empty title="변화가 관측된 규칙이 없습니다" />}
        {rep.unchanged.length > 0 && <div className="note" style={{ padding: "10px 16px", borderTop: "1px solid var(--border)" }}>
          변화 없음: {rep.unchanged.map((u) => <span key={u.name} className="mono" style={{ marginRight: 12 }}>{u.name} ({u.target_change}) <span style={{ color: "var(--ok)" }}>{u.verdict}</span></span>)}
        </div>}
      </Panel>

      <div className="g" style={{ alignItems: "start" }}>
        <Panel className="s5" title="결정적 비교 판정" sub="기대 조건 파일 기준" source={<Source>보고서 (실측)</Source>}>
          {changed.map((r) => (
            <div key={r.name} style={{ marginBottom: 14 }}>
              <div className="hs" style={{ marginBottom: 6 }}><span className="mono" style={{ fontWeight: 600 }}>{r.name}</span>
                {[...new Map(r.verdicts.map((v) => [v.text, v])).values()].map((v) => <Tag key={v.text} tone={v.tone === "bad" ? "bad" : v.tone === "ok" ? "ok" : "neutral"}>{v.text}</Tag>)}</div>
              <ul style={{ margin: 0, paddingLeft: 18, color: "var(--text-2)", fontSize: 12.5 }}>{r.findings.map((f, i) => <li key={i} style={{ marginBottom: 3 }}>{f}</li>)}</ul>
            </div>
          ))}
          {rep.footer && <div className="note mono" style={{ fontSize: 11 }}>{rep.footer}</div>}
        </Panel>
        <Panel className="s7" title="변경 의도 추론 (LLM 보조 판정)" sub="변경 설명 · 기대 조건 대비 · 결정적 결과는 수정하지 않음" actions={<DemoBadge />}>
          {intent ? <IntentView reportId={rep.id} intent={intent} /> : <Empty title="이 보고서에 대한 의도 추론 결과가 없습니다" />}
        </Panel>
      </div>

      <Panel title="설정 차이" sub="before/prometheus.yml → after/prometheus.yml" source={<Source>보고서</Source>}>
        <Diff lines={rep.diff} maxHeight={360} />
      </Panel>
    </>
  );
}

const Stat = ({ k, v, tone, note }: { k: string; v: string; tone?: string; note?: string }) => (
  <div style={{ border: "1px solid var(--border)", borderRadius: 6, padding: "8px 12px" }}>
    <div className="note">{k}</div>
    <div style={{ fontSize: 20, fontWeight: 600, color: tone }}>{v}</div>
    {note && <div className="note" style={{ fontSize: 11 }}>{note}</div>}
  </div>
);

function RuleCompare({ r }: { r: ReportRule }) {
  const first = r.stage ? STAGE_ROW[r.stage] : -1;
  const pred = r.groups.find((g) => g.kind.startsWith("예측"));
  const act = r.groups.find((g) => g.kind.startsWith("실제"));
  const lab = (x: { labels: Record<string, string>; receiver: string | null } | null) => x ? <span className="mono" style={{ fontSize: 12 }}>{["site", "team", "instance", "equipment_id", "phase"].filter((k) => x.labels[k] != null).map((k) => `${k}=${x.labels[k]}`).join(" ")}</span> : null;
  const cells: [React.ReactNode, React.ReactNode, React.ReactNode][] = [
    [r.series.map((s) => <div key={s.selector} className="mono" style={{ fontSize: 12 }}>{s.selector}</div>),
      r.series.map((s) => <div key={s.selector}>{s.before_n}<span className="unit">개</span></div>),
      r.series.map((s) => <div key={s.selector} style={{ color: s.before_n !== s.after_n ? "var(--bad)" : s.changed ? "var(--warn)" : undefined }}>{s.after_n}<span className="unit">개</span>{s.changed && s.before_n === s.after_n ? <span className="note"> · 라벨 분포 변화</span> : null}</div>)],
    [r.alerts.map((a) => <div key={a.target} className="id">{a.target}</div>),
      r.alerts.map((a) => <div key={a.target}>{a.before ? lab(a.before) : <span className="muted">없음</span>}</div>),
      r.alerts.map((a) => <div key={a.target} style={{ color: a.changed ? "var(--warn)" : undefined }}>{a.after ? lab(a.after) : <span style={{ color: "var(--bad)" }}>없음</span>}</div>)],
    [<><div className="note">수신처</div>{pred && <div className="note" style={{ marginTop: 4 }}>묶음 (group_by 예측)</div>}</>,
      <><div className="mono">{[...new Set(r.alerts.map((a) => a.before?.receiver).filter(Boolean))].join(", ") || "—"}</div>{pred && pred.before.map((x) => <div key={x} className="mono" style={{ fontSize: 11.5, color: "var(--text-2)" }}>{x}</div>)}</>,
      <><div className="mono" style={{ color: r.alerts.some((a) => a.before?.receiver !== a.after?.receiver) ? "var(--bad)" : undefined }}>{[...new Set(r.alerts.map((a) => a.after?.receiver).filter(Boolean))].join(", ") || "—"}</div>{pred && (pred.after.length ? pred.after.map((x) => <div key={x} className="mono" style={{ fontSize: 11.5, color: pred.changed ? "var(--warn)" : "var(--text-2)" }}>{x}</div>) : <div className="note" style={{ color: "var(--bad)" }}>없음</div>)}</>],
    [<div className="note">{act?.kind || "기록기 실제 수신"}</div>,
      <>{act ? act.before.map((x) => <div key={x} className="mono" style={{ fontSize: 11.5 }}>{kstify(x)}</div>) : <span className="muted">—</span>}</>,
      <>{act ? (act.after.length ? act.after.map((x) => <div key={x} className="mono" style={{ fontSize: 11.5 }}>{kstify(x)}</div>) : <span style={{ color: "var(--bad)" }}>수신 없음</span>) : <span className="muted">—</span>}</>],
  ];
  return (
    <div style={{ borderBottom: "1px solid var(--border)" }}>
      <div className="hs" style={{ padding: "12px 16px 6px" }}>
        <span className="mono" style={{ fontSize: 14, fontWeight: 600 }}>{r.name}</span>
        <span className="note">연결 키 {r.link_keys || "—"} · 대상 변화 {r.target_change || "—"}</span>
      </div>
      {r.expr && <div style={{ padding: "0 16px 8px" }}><code style={{ fontSize: 11.5, color: "var(--text-2)" }}>{r.expr}</code></div>}
      <table className="tbl" style={{ tableLayout: "fixed" }}>
        <colgroup><col style={{ width: 210 }} /><col style={{ width: "28%" }} /><col /><col /></colgroup>
        <thead><tr><th>단계</th><th>관측 대상</th><th>변경 전</th><th>변경 후</th></tr></thead>
        <tbody>{ROWS.map((name, i) => (
          <tr key={name} style={i === first ? { background: "rgba(76,150,218,.06)" } : undefined}>
            <td className="wrap" style={{ verticalAlign: "top", paddingTop: 10 }}>
              <div style={{ fontWeight: 500 }}>{i + 1}. {name}</div>
              {i === first && <div style={{ marginTop: 4 }}><Tag tone="info">최초 관측</Tag></div>}
            </td>
            {cells[i].map((c, j) => <td key={j} className="wrap" style={{ verticalAlign: "top", paddingTop: 10, paddingBottom: 10 }}>{c}</td>)}
          </tr>
        ))}</tbody>
      </table>
      {r.series.some((s) => s.changed) && (
        <details style={{ padding: "8px 16px 12px" }}>
          <summary className="note" style={{ cursor: "pointer" }}>라벨 분포 변화 보기 (선택자별 참조 라벨)</summary>
          {r.series.filter((s) => s.changed).map((s) => <LabelDist key={s.selector} sel={s.selector} before={s.before} after={s.after} />)}
        </details>
      )}
    </div>
  );
}

function LabelDist({ sel, before, after }: { sel: string; before: any; after: any }) {
  if (typeof before !== "object" || typeof after !== "object") return null;
  const keys = [...new Set([...Object.keys(before || {}), ...Object.keys(after || {})])].sort();
  return (
    <div style={{ marginTop: 10 }}>
      <div className="mono" style={{ fontSize: 12, marginBottom: 6 }}>{sel}</div>
      <table className="tbl dense"><thead><tr><th style={{ width: 130 }}>라벨</th><th>변경 전</th><th>변경 후</th></tr></thead>
        <tbody>{keys.map((k) => {
          const b = before?.[k], a = after?.[k];
          const same = JSON.stringify(b) === JSON.stringify(a);
          const chips = (o: any, other: any, side: "b" | "a") => o ? Object.entries(o).map(([v, n]) => <Lbl key={v} k={v} v={`×${n}`} mode={same ? "" : !other || other[v] == null ? (side === "b" ? "del" : "add") : other[v] !== n ? "chg" : ""} />) : <span className="muted">없음</span>;
          return <tr key={k}><td className="mono" style={{ color: same ? "var(--text-2)" : "var(--warn)" }}>{k}</td><td className="wrap">{chips(b, a, "b")}</td><td className="wrap">{chips(a, b, "a")}</td></tr>;
        })}</tbody></table>
    </div>
  );
}

// ---------------------------------------------------------------- LLM 보조 판정 (모의)
const VT: Record<string, any> = { consistent: "ok", inconsistent: "bad", unknown: "neutral" };
const RS: Record<Review["status"], [string, any]> = { pending: ["검토 대기", "neutral"], accepted: ["운영자 확인", "ok"], rejected: ["운영자 기각", "bad"] };

function IntentView({ reportId, intent }: { reportId: string; intent: (typeof MOCK_INTENT)[string] }) {
  const [reviews, setReviews] = useState<Record<string, Review>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.reviews().then(setReviews).catch((e) => setErr(e.message)); }, [reportId]);
  const save = async (it: IntentItem, status: Review["status"]) => {
    const key = `${reportId}:${it.id}`;
    setBusy(key);
    try { setReviews(await api.saveReview(key, status)); setErr(null); } catch (e: any) { setErr(e.message); } finally { setBusy(null); }
  };
  return (
    <div>
      <div className="banner warn" style={{ marginBottom: 12 }}>
        이 영역은 모의 데이터입니다. alertlens.py 0.1 보고서에는 LLM 판정이 포함되어 있지 않으며, 아래 변경 설명·판정·집계는 화면 구성을 위한 예시입니다.
      </div>
      <dl className="dl" style={{ gridTemplateColumns: "96px 1fr", marginBottom: 12 }}>
        <dt>변경 설명</dt><dd><pre style={{ margin: 0, fontFamily: "var(--font)", fontSize: 12.5, whiteSpace: "pre-wrap", color: "var(--text)", lineHeight: 1.6 }}>{intent.change_description}</pre></dd>
        <dt>모델</dt><dd className="mono note">{intent.model}</dd>
      </dl>
      {err && <div className="banner" style={{ marginBottom: 10 }}>검토 상태 저장 실패: {err}</div>}
      {intent.items.map((it) => {
        const key = `${reportId}:${it.id}`;
        const rv = reviews[key];
        return (
          <div key={it.id} style={{ border: "1px solid var(--border)", borderRadius: 6, padding: 12, marginBottom: 10 }}>
            <div className="hs">
              <span className="mono note">{it.id}</span>
              <Tag tone={VT[it.verdict]}>{VERDICT_TEXT[it.verdict]}</Tag>
              <span className="note">5회 질의: 맞음 {it.votes.consistent} · 어긋남 {it.votes.inconsistent} · 불가 {it.votes.unknown}</span>
              <span className="ml-auto"><Tag tone={RS[rv?.status || "pending"][1]}>{RS[rv?.status || "pending"][0]}</Tag></span>
            </div>
            <div style={{ marginTop: 8, fontSize: 12.5 }}><span className="k">관측 변화 </span>{it.observed}</div>
            <div style={{ marginTop: 4, fontSize: 12.5 }}><span className="k">판정 사유 </span>{it.rationale}</div>
            {it.expected && <div style={{ marginTop: 4, fontSize: 12.5 }}><span className="k">추론한 기대 조건 </span>{it.expected}</div>}
            <table className="tbl dense" style={{ marginTop: 8 }}>
              <thead><tr><th style={{ width: 120 }}>근거 출처</th><th style={{ width: 200 }}>위치</th><th>인용</th></tr></thead>
              <tbody>{it.evidence.map((e, i) => <tr key={i}><td className="muted">{{ change_description: "변경 설명", config_diff: "설정 차이", expectations: "기대 조건", rule: "경보 규칙" }[e.source]}</td><td className="mono" style={{ fontSize: 11.5 }}>{e.location}</td><td className="mono wrap" style={{ fontSize: 11.5 }}>"{e.quote}"</td></tr>)}</tbody>
            </table>
            <div className="hs" style={{ marginTop: 10 }}>
              <span className="note">운영자 검토{rv ? ` · ${mdTime(rv.ts)}` : ""}</span>
              <span className="ml-auto hs">
                <button className="btn sm" disabled={busy === key} onClick={() => save(it, "accepted")}>확인</button>
                <button className="btn sm" disabled={busy === key} onClick={() => save(it, "rejected")}>기각</button>
                <button className="btn sm ghost" disabled={busy === key} onClick={() => save(it, "pending")}>보류</button>
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
