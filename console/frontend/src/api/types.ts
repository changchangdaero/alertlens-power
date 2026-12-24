// 백엔드(server.py) 응답 구조. 값은 Prometheus·Alertmanager·webhook 기록기·보고서에서 온 실측값이다.

export type Level = "normal" | "warning" | "critical" | "stale" | "unknown";
export type Tone = "ok" | "warn" | "bad" | "info" | "stale" | "neutral";

export interface Threshold { op: ">" | "<" | ">=" | "<="; value: number; severity: "warning" | "critical" }

export interface Family { name: string; unit: string; metric_name: string; threshold: Threshold; alert: string; query: string }

export interface Meta {
  version: string; title: string; org: string;
  sites: Record<string, { name: string }>;
  receivers: Record<string, string>;
  families: Record<string, Family>;
  group_by: string[];
  endpoints: { prometheus: string; alertmanager: string; recorder: string | null };
  links: { prometheus_ui: string; alertmanager_ui: string; grafana: string | null };
  poll_seconds: number;
}

export interface SourceHealth { ok: boolean | null; version?: string; latency_ms?: number; error?: string; records?: number }
export interface Health {
  prometheus: SourceHealth; alertmanager: SourceHealth; recorder: SourceHealth;
  collect?: { targets?: number; up?: number; last?: number | null; error?: string };
}

export interface Phase { phase?: string; value: number; current_a?: number; rated_a?: number; over?: boolean; alert?: boolean; labels: Record<string, string> }
export interface Consistency { code: string; text: string; detail: string; sev: "ok" | "info" | "warn" | "bad" }
export interface Device {
  key: string; family: string; family_name: string; id: string;
  site: string | null; site_from: string | null; team: string | null;
  labels: Record<string, string>; label_issues: string[];
  unit: string; metric_name: string; threshold: Threshold;
  phases: Phase[]; value: number | null; last_value?: number;
  current_a: number | null; current_sum_a?: number | null; rated_a: number | null; imbalance?: number | null;
  level: Level; unidentified: boolean;
  alert: { state: string; activeAt: string; severity: string; labels: Record<string, string>; value: string } | null;
  receivers: string[]; expected_receiver: string | null; consistency: Consistency;
}
export interface SiteSummary { code: string; name: string; total: number; normal: number; warning: number; critical: number; stale: number; issues: number; receivers: string[]; current_a: number }
export interface Group { labels: Record<string, string>; receiver: string; alerts: any[]; members?: { id: string; site: string | null }[]; sites?: string[]; merged?: boolean }
export interface Change { id: string; ts: number; component: string; summary: string; added: number; removed: number; hash_before: string; hash_after: string; diff?: string[] }
export interface Overview {
  ts: number;
  kpi: Record<string, any>;
  devices: Device[]; sites: SiteSummary[]; alarms: any[]; groups: Group[];
  group_issues: any[]; changes: Change[]; errors: string[];
  sources: { prometheus: boolean; alertmanager: boolean };
}

export interface Series { name: string; id: string; site: string | null; labels: Record<string, string>; values: [number, number][] }
export interface SeriesResp {
  start: number; end: number; step: number;
  families: Record<string, { name: string; unit: string; metric_name: string; threshold: Threshold; query: string; series: Series[] }>;
  alerts: Record<string, [number, number][]>;
  annotations: { ts: number; text: string; component: string; id: string }[];
  site_current: { site: string | null; values: [number, number][] }[];
  errors: string[];
}

export interface TraceRow {
  kind: "alert" | "candidate"; id: string | null; id_source: string | null;
  alertname: string; equipment_id: string; phase: string | null; site: string | null; site_label: string | null;
  team: string | null; severity: string | null; state: string | null; since: number | null;
  value: number | null; unit: string;
  labels_prom: Record<string, string> | null; labels_am: Record<string, string> | null;
  am_state: string | null; am_starts: number | null; receivers: string[]; expected: string | null;
  group: { receiver: string; labels: Record<string, string>; sites: string[]; merged: boolean; size: number } | null;
  received_at: number | null; deliveries: { ts: number; receiver: string; status: string; groupLabels: Record<string, string>; count: number }[];
  class: string; class_text: string; device_key: string | null; series_labels?: Record<string, string>;
}
export interface Trace {
  ts: number; rows: TraceRow[]; errors: string[];
  sources: { prometheus: boolean; alertmanager: boolean };
  stages: {
    collect: { ok: boolean; targets: number; up: number; last: number | null; devices: number };
    evaluate: { ok: boolean; firing: number; pending: number; candidates: number };
    alertmanager: { ok: boolean; active: number; groups: number; merged: number };
    webhook: { configured: boolean; ok: boolean; error: string | null; records_1h: number; last: number | null };
  };
  events: { ts: number; kind: string; labels: Record<string, string> }[];
}

export interface ReportRule {
  name: string; meta: string; link_keys: string | null; target_change: string | null; expr: string | null; stage: string | null;
  verdicts: { text: string; tone: string }[]; findings: string[];
  series: { selector: string; before_n: number | null; after_n: number | null; before: any; after: any; changed: boolean }[];
  alerts: { target: string; before: { labels: Record<string, string>; receiver: string | null } | null; after: { labels: Record<string, string>; receiver: string | null } | null; changed: boolean }[];
  groups: { kind: string; before: string[]; after: string[]; changed: boolean }[];
}
export interface Report {
  id: string; file: string; mtime: number; title: string; title_ko: string;
  meta: { before?: string; before_ts?: string; after?: string; after_ts?: string; expectations?: string };
  summary: { changed?: number; total?: number; defects?: number; stage?: string };
  diff: { kind: string; text: string }[]; rules: ReportRule[];
  unchanged: { name: string; target_change: string; verdict: string }[];
  footer: string | null; verdicts: string[];
}
export type ReportListItem = Pick<Report, "id" | "file" | "mtime" | "title" | "title_ko" | "meta" | "summary" | "verdicts"> & { rules: string[] };

export interface Review { status: "pending" | "accepted" | "rejected"; note: string; by: string; ts: number }
