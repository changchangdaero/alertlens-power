import type { Health, Meta, Overview, SeriesResp, Trace, Report, ReportListItem, Change, Review } from "./types";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { cache: "no-store", ...init });
  let body: any;
  try { body = await r.json(); } catch { throw new Error(`HTTP ${r.status}`); }
  if (!r.ok) throw new Error(body?.error || `HTTP ${r.status}`);
  return body as T;
}

export const api = {
  meta: () => req<Meta>("/api/meta"),
  health: () => req<Health>("/api/health"),
  overview: () => req<Overview>("/api/overview"),
  series: (range: string) => req<SeriesResp>(`/api/series?range=${encodeURIComponent(range)}`),
  trace: () => req<Trace>("/api/alert-trace"),
  alerts: () => req<any>("/api/alerts"),
  changes: () => req<{ changes: Change[] }>("/api/changes"),
  change: (id: string) => req<Change & { before: string; after: string }>(`/api/changes/${encodeURIComponent(id)}`),
  reports: () => req<{ reports: ReportListItem[]; dir: string }>("/api/reports"),
  report: (id: string) => req<Report>(`/api/reports/${encodeURIComponent(id)}`),
  system: () => req<any>("/api/system"),
  deliveries: () => req<{ deliveries: any[] | null; error?: string }>("/api/deliveries"),
  reviews: () => req<Record<string, Review>>("/api/reviews"),
  saveReview: (key: string, status: Review["status"], note = "") =>
    req<Record<string, Review>>("/api/reviews", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, status, note }) }),
};
