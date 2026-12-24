import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Change } from "../api/types";
import { usePoll } from "../hooks/useApp";
import { PageHead } from "../components/layout/Shell";
import { Diff, Empty, ErrorState, Loading, Panel, Source, Tag } from "../components/ui";
import { ago, dateTime, kstLocal, mdTime } from "../lib/format";

export default function Changes({ args }: { args: string[] }) {
  const ch = usePoll(() => api.changes(), []);
  const reps = usePoll(() => api.reports(), []);
  const [sel, setSel] = useState<string | null>(args[0] || null);
  const [cur, setCur] = useState<(Change & { before: string; after: string }) | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const list = ch.data?.changes || [];
  useEffect(() => { if (!sel && list.length) setSel(list[0].id); }, [list.length]);
  useEffect(() => {
    if (!sel) return;
    setCur(null);
    api.change(sel).then((c) => { setCur(c); setErr(null); }).catch((e) => setErr(e.message));
    history.replaceState(null, "", `#/changes/${encodeURIComponent(sel)}`);
  }, [sel]);
  const related = (c: Change) => (reps.data?.reports || []).filter((r) => {
    const a = kstLocal(r.meta?.before_ts), b = kstLocal(r.meta?.after_ts);
    return a && b && c.ts >= a - 30 && c.ts <= b + 30;
  });

  return (
    <div className="page">
      <PageHead title="설정 변경 이력" desc="Prometheus · Alertmanager 가 실제로 적용한 설정 원문을 주기적으로 비교해 바뀐 시각과 전후 차이를 기록합니다." />
      <div className="split">
        <Panel title="감지된 변경" sub={`${list.length}건`} flush source={<Source>콘솔 기록</Source>}
          footer={<span>콘솔이 실행 중일 때만 기록됩니다</span>}>
          {ch.data ? (list.length ? list.map((c) => (
            <a key={c.id} className={`list-i ${c.id === sel ? "on" : ""}`} onClick={() => setSel(c.id)}>
              <div className="hs"><Tag tone="neutral">{c.component === "prometheus" ? "Prometheus" : "Alertmanager"}</Tag><span className="mono" style={{ fontSize: 12 }}>{mdTime(c.ts)}</span><span className="ml-auto note">{ago(c.ts)}</span></div>
              <div className="m" style={{ color: "var(--text)" }}>{c.summary}</div>
              <div className="chips"><span className="mono" style={{ fontSize: 11.5 }}><span style={{ color: "var(--ok)" }}>+{c.added}</span> <span style={{ color: "var(--bad)" }}>−{c.removed}</span></span>
                {related(c).length > 0 && <Tag tone="info">보고서 {related(c).length}</Tag>}</div>
            </a>)) : <Empty title="감지된 설정 변경이 없습니다">실험 환경에서 설정을 바꾸고 /-/reload 로 적용하면 기록됩니다</Empty>)
            : ch.error ? <ErrorState detail={ch.error} /> : <Loading />}
        </Panel>
        <div className="col">
          {err && <ErrorState detail={err} />}
          {sel && !cur && !err && <Panel title="설정 차이"><Loading rows={8} /></Panel>}
          {cur && <>
            <section className="panel"><div className="panel-b" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
              <div><div className="note">감지 시각 (KST)</div><div className="mono" style={{ fontSize: 15 }}>{dateTime(cur.ts)}</div></div>
              <div><div className="note">대상</div><div style={{ fontSize: 15 }}>{cur.component === "prometheus" ? "Prometheus (/api/v1/status/config)" : "Alertmanager (/api/v2/status)"}</div></div>
              <div><div className="note">변경 줄</div><div className="mono" style={{ fontSize: 15 }}><span style={{ color: "var(--ok)" }}>+{cur.added}</span> <span style={{ color: "var(--bad)" }}>−{cur.removed}</span></div></div>
              <div><div className="note">설정 해시</div><div className="mono" style={{ fontSize: 13 }}>{cur.hash_before} → {cur.hash_after}</div></div>
            </div></section>
            <Panel title="설정 차이" sub={cur.summary} source={<Source>적용된 설정 원문 (기본값 포함)</Source>}>
              <Diff lines={cur.diff || []} maxHeight={520} />
            </Panel>
            <Panel title="연결된 영향 분석" sub="변경 전후 스냅샷 시각이 이 변경을 포함하는 보고서">
              {related(cur).length ? related(cur).map((r) => <div key={r.id} className="hs" style={{ marginBottom: 6 }}><Tag tone={r.summary?.defects ? "bad" : "ok"}>결함 후보 {r.summary?.defects ?? 0}</Tag><a href={`#/impact/${r.id}`}>{r.title_ko}</a></div>)
                : <div className="note">시간이 겹치는 보고서가 없습니다. 실험 PC에서 <code>python alertlens.py snapshot</code> → 변경 적용 → <code>snapshot</code> → <code>diff</code> 순서로 보고서를 만들면 여기에 연결됩니다.</div>}
            </Panel>
          </>}
          {!sel && ch.data && <Panel title="설정 차이"><Empty title="왼쪽에서 변경을 선택하세요" /></Panel>}
        </div>
      </div>
    </div>
  );
}
