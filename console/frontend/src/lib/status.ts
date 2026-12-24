import type { Device, Tone, Threshold, Meta } from "../api/types";

export const COLORS = { ok: "#35b985", warn: "#e2aa4a", bad: "#d96565", info: "#4c96da", stale: "#8592a3", neutral: "#93a2b5" };
// 시계열 계열색: 상태색과 겹치지 않도록 청색·청록·보라 계열 위주
export const SERIES = ["#4c96da", "#59b6c9", "#9b8fd9", "#c9a26b", "#7fa3c6", "#d07fa8", "#8dbb7a", "#b8c3d1"];

export function levelTone(d: Pick<Device, "level" | "unidentified">): Tone {
  if (d.level === "stale") return "stale";
  if (d.unidentified) return "warn";
  if (d.level === "critical") return "bad";
  if (d.level === "warning") return "warn";
  if (d.level === "normal") return "ok";
  return "stale";
}
export function levelText(d: Pick<Device, "level" | "unidentified">): string {
  if (d.level === "stale") return "수집 끊김";
  if (d.unidentified) return "식별 불가";
  return { normal: "정상", warning: "경고", critical: "위험", unknown: "미상" }[d.level as string] || "미상";
}
export const consTone = (code: string): Tone =>
  (({ ok: "neutral", delivered: "ok", pending: "info", unsent: "info", missing: "bad", misrouted: "bad", unidentified: "warn", stale: "stale", orphan: "warn" } as Record<string, Tone>)[code] || "neutral");

export const sevTone = (s?: string | null): Tone => (s === "critical" ? "bad" : s === "warning" ? "warn" : s === "info" ? "info" : "neutral");
export const sevText = (s?: string | null) => (s === "critical" ? "위험" : s === "warning" ? "경고" : s === "info" ? "정보" : "—");

export const isOver = (v: number | null | undefined, t?: Threshold | null) =>
  v != null && !!t && (t.op === "<" ? v < t.value : t.op === "<=" ? v <= t.value : t.op === ">=" ? v >= t.value : v > t.value);

export const siteName = (meta: Meta, code?: string | null) => (code ? meta.sites[code]?.name || code : "사이트 미상");
export const shortSite = (meta: Meta, code?: string | null) => siteName(meta, code).replace(" 전기실", "");
export const recvName = (meta: Meta, r?: string | null) => (r ? meta.receivers[r] || r : "—");

export const TRACE_CLASS: Record<string, { tone: Tone; text: string; desc: string }> = {
  delivered: { tone: "ok", text: "전달 확인", desc: "기대 수신처의 webhook 수신 기록과 일치" },
  unverified: { tone: "neutral", text: "수신 미확인", desc: "Alertmanager 라우팅 결과만 있고 webhook 수신 기록이 없음" },
  rerouted: { tone: "bad", text: "경로 변경", desc: "실제 수신처가 기대 수신처(owners)와 다름" },
  merged: { tone: "bad", text: "그룹 병합", desc: "서로 다른 사이트의 경보가 한 알림 묶음에 들어감" },
  missing: { tone: "bad", text: "미발생 후보", desc: "계측값은 임계치를 넘었지만 Prometheus 경보가 없음" },
  am_missing: { tone: "warn", text: "AM 미수신", desc: "Prometheus 경보가 Alertmanager에 도착하지 않음" },
  pending: { tone: "info", text: "평가 대기", desc: "규칙 for 기간 대기 중" },
  unidentified: { tone: "warn", text: "식별 손실", desc: "설비 식별 라벨이 수집기 주소로 바뀌거나 중복됨" },
};
