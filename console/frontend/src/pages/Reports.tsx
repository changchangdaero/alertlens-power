import { ExternalLink } from "lucide-react";
import { api } from "../api/client";
import { usePoll } from "../hooks/useApp";
import { PageHead } from "../components/layout/Shell";
import { Async, DataTable, Panel, Source, Tag } from "../components/ui";
import { mdTime } from "../lib/format";

export default function Reports() {
  const r = usePoll(() => api.reports(), []);
  return (
    <div className="page">
      <PageHead title="보고서" desc="alertlens.py diff 가 만든 HTML 보고서 목록입니다. 보고서 폴더에 새 파일을 넣으면 자동으로 나타납니다." />
      <Panel title="분석 보고서" sub={r.data ? r.data.dir : ""} flush source={<Source>보고서 폴더</Source>}>
        <Async {...r}>{(d) => (
          <DataTable rows={d.reports} rowKey={(x) => x.id} empty="보고서가 없습니다"
            cols={[
              { key: "id", head: "ID", render: (x) => <span className="id">{x.id}</span>, sort: (x) => x.id },
              { key: "t", head: "시나리오", render: (x) => <div><div style={{ fontWeight: 500 }}>{x.title_ko}</div><div className="note mono" style={{ fontSize: 11 }}>{x.title}</div></div> },
              { key: "b", head: "변경 전 (KST)", render: (x) => <span className="mono" style={{ fontSize: 12 }}>{x.meta?.before} · {(x.meta?.before_ts || "").replace("T", " ").slice(5)}</span> },
              { key: "a", head: "변경 후 (KST)", render: (x) => <span className="mono" style={{ fontSize: 12 }}>{x.meta?.after} · {(x.meta?.after_ts || "").replace("T", " ").slice(5)}</span> },
              { key: "c", head: "변화 규칙", align: "r", render: (x) => `${x.summary?.changed ?? "—"} / ${x.summary?.total ?? "—"}` },
              { key: "d", head: "결함 후보", align: "r", render: (x) => <span style={{ color: x.summary?.defects ? "var(--bad)" : undefined }}>{x.summary?.defects ?? 0}</span>, sort: (x) => x.summary?.defects ?? 0 },
              { key: "s", head: "최초 관측", render: (x) => <Tag tone="neutral">{x.summary?.stage || "—"}</Tag> },
              { key: "v", head: "판정", render: (x) => <span className="hs">{(x.verdicts || []).map((v) => <Tag key={v} tone="bad">{v}</Tag>)}</span> },
              { key: "f", head: "파일", render: (x) => <span className="mono muted" style={{ fontSize: 12 }}>{x.file} · {mdTime(x.mtime)}</span> },
              { key: "o", head: "", align: "r", render: (x) => <span className="hs"><a className="btn sm" href={`#/impact/${x.id}`}>영향 분석</a><a className="btn sm ghost" href={`/reports/${encodeURIComponent(x.file)}`} target="_blank" rel="noreferrer"><ExternalLink size={13} />원문</a></span> },
            ]} />)}</Async>
      </Panel>
    </div>
  );
}
