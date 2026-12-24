import type { ReactNode } from "react";
import { Activity, BellRing, Database, FileText, GitCompareArrows, History, LayoutDashboard, RefreshCw, Server } from "lucide-react";
import { useApp } from "../../hooks/useApp";
import { RANGES, ago, time } from "../../lib/format";
import { Dot } from "../ui";
import type { SourceHealth } from "../../api/types";

export const NAV = [
  { path: "", label: "통합 관제", icon: LayoutDashboard },
  { path: "equipment", label: "설비 모니터링", icon: Server },
  { path: "alerts", label: "경보 분석", icon: BellRing, badge: "alerts" },
  { path: "changes", label: "설정 변경 이력", icon: History },
  { path: "impact", label: "변경 영향 분석", icon: GitCompareArrows },
  { path: "reports", label: "보고서", icon: FileText },
  { path: "collection", label: "데이터 수집 상태", icon: Database },
];

export function Sidebar({ current, badges }: { current: string; badges: Record<string, number> }) {
  const { meta } = useApp();
  return (
    <aside className="sidebar">
      <div className="sb-brand">
        <span className="mark"><Activity size={16} strokeWidth={2} /></span>
        <div><b>AlertLens</b><small>경보 경로 검증 콘솔</small></div>
      </div>
      <nav className="sb-nav" aria-label="주 메뉴">
        <div className="sb-sec">관제</div>
        {NAV.slice(0, 3).map((n) => <NavItem key={n.path} n={n} on={current === n.path} count={n.badge ? badges[n.badge] : 0} />)}
        <div className="sb-sec">변경 검증</div>
        {NAV.slice(3, 6).map((n) => <NavItem key={n.path} n={n} on={current === n.path} />)}
        <div className="sb-sec">운영</div>
        {NAV.slice(6).map((n) => <NavItem key={n.path} n={n} on={current === n.path} />)}
      </nav>
      <div className="sb-foot">
        <div>{meta.org}</div>
        <div className="mono">AlertLens Console v{meta.version}</div>
      </div>
    </aside>
  );
}

function NavItem({ n, on, count }: { n: (typeof NAV)[number]; on: boolean; count?: number }) {
  const Icon = n.icon;
  return (
    <a className={`sb-item ${on ? "on" : ""}`} href={`#/${n.path}`} aria-current={on ? "page" : undefined}>
      <Icon size={18} strokeWidth={1.75} />{n.label}
      {!!count && <span className="count" title="경보 정합성 이상">{count}</span>}
    </a>
  );
}

function Conn({ name, h }: { name: string; h?: SourceHealth }) {
  const tone = h == null ? "off" : h.ok === true ? "ok" : h.ok === null ? "off" : "bad";
  const text = h == null ? "확인 중" : h.ok === true ? "연결" : h.ok === null ? "미설정" : "연결 실패";
  return (
    <span className="ds" title={h?.error || (h?.version ? `v${h.version}` : "")}>
      <Dot tone={tone as any} />{name}
      <span style={{ color: tone === "bad" ? "var(--bad)" : "var(--text-2)" }}>{text}</span>
      {h?.ok && h.version && <span className="meta">v{h.version}{h.latency_ms != null ? ` · ${h.latency_ms}ms` : ""}</span>}
    </span>
  );
}

export function Topbar({ page }: { page: string }) {
  const { health, range, setRange, refresh, setRefresh, refreshNow } = useApp();
  const last = health?.collect?.last;
  const lag = last ? Date.now() / 1000 - last : null;
  const stale = lag != null && lag > 60;
  return (
    <header className="topbar">
      <div className="tb-crumb"><span className="root">AlertLens</span><span className="root" style={{ color: "var(--text-3)" }}>/</span><b>{page}</b></div>
      <span className="tb-sep" />
      <Conn name="Prometheus" h={health?.prometheus} />
      <Conn name="Alertmanager" h={health?.alertmanager} />
      <Conn name="webhook 기록기" h={health?.recorder} />
      <div className="tb-grow" />
      <label className="hs" style={{ gap: 6, fontSize: 12, color: "var(--text-2)" }}><span className="tb-label">기간</span>
        <select className="sel" value={range} onChange={(e) => setRange(e.target.value)}>
          {RANGES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </label>
      <label className="hs" style={{ gap: 6, fontSize: 12, color: "var(--text-2)" }}><span className="tb-label">갱신</span>
        <select className="sel" value={refresh} onChange={(e) => setRefresh(Number(e.target.value))}>
          {[[5, "5초"], [10, "10초"], [15, "15초"], [30, "30초"], [60, "1분"], [0, "수동"]].map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </label>
      <button className="btn ghost" onClick={refreshNow} title="지금 갱신" aria-label="지금 갱신"><RefreshCw size={16} strokeWidth={1.8} /></button>
      <span className="tb-sep" />
      <span className={`tb-last ${stale || health?.collect?.error ? "warn" : ""}`} title="Prometheus 수집 대상 중 가장 최근 수집 시각">
        <span className="tb-label">마지막 수집 </span><b>{last ? time(last) : "—"}</b>{" "}
        {health?.collect?.error ? <span style={{ color: "var(--bad)" }}>확인 불가</span> : last ? <span>({ago(last)}{stale ? " · 지연" : ""})</span> : null}
      </span>
    </header>
  );
}

export function PageHead({ title, desc, tools }: { title: string; desc?: ReactNode; tools?: ReactNode }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1>{desc && <p>{desc}</p>}</div>
      {tools && <div className="tools">{tools}</div>}
    </div>
  );
}
