// 시각은 모두 KST 로 표기한다.
const TZ = "Asia/Seoul";
const fT = new Intl.DateTimeFormat("ko-KR", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const fHM = new Intl.DateTimeFormat("ko-KR", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
const fD = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });

export function toSec(v: unknown): number | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") return v > 1e11 ? v / 1000 : v;
  const t = Date.parse(String(v));
  return Number.isNaN(t) ? null : t / 1000;
}
/** 보고서의 타임존 없는 시각은 KST 로 해석 */
export const kstLocal = (s?: string | null) => (s && !/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? toSec(s + "+09:00") : toSec(s));

export const time = (v: unknown) => { const s = toSec(v); return s == null ? "—" : fT.format(s * 1000); };
export const hm = (v: unknown) => { const s = toSec(v); return s == null ? "—" : fHM.format(s * 1000); };
export const date = (v: unknown) => { const s = toSec(v); return s == null ? "—" : fD.format(s * 1000); };
export const dateTime = (v: unknown) => { const s = toSec(v); return s == null ? "—" : `${date(s)} ${time(s)}`; };
export const mdTime = (v: unknown) => { const s = toSec(v); return s == null ? "—" : `${date(s).slice(5)} ${time(s)}`; };

export function ago(v: unknown): string {
  const s = toSec(v);
  if (s == null) return "—";
  const d = Math.max(0, Date.now() / 1000 - s);
  if (d < 60) return `${Math.floor(d)}초 전`;
  if (d < 3600) return `${Math.floor(d / 60)}분 전`;
  if (d < 86400) return `${Math.floor(d / 3600)}시간 ${Math.floor((d % 3600) / 60)}분 전`;
  return `${Math.floor(d / 86400)}일 전`;
}
export function dur(sec: number | null | undefined): string {
  if (sec == null) return "—";
  sec = Math.max(0, sec);
  if (sec < 60) return `${Math.round(sec)}초`;
  if (sec < 3600) return `${Math.floor(sec / 60)}분 ${Math.round(sec % 60)}초`;
  return `${Math.floor(sec / 3600)}시간 ${Math.floor((sec % 3600) / 60)}분`;
}

export const num = (v: number | null | undefined, d = 1) =>
  v == null || Number.isNaN(v) ? "—" : Number(v).toLocaleString("ko-KR", { minimumFractionDigits: d, maximumFractionDigits: d });
export const int = (v: number | null | undefined) => (v == null ? "—" : Number(v).toLocaleString("ko-KR"));

export const RANGES: [string, string, number][] = [
  ["15m", "최근 15분", 900], ["1h", "최근 1시간", 3600], ["3h", "최근 3시간", 10800],
  ["6h", "최근 6시간", 21600], ["12h", "최근 12시간", 43200], ["24h", "최근 24시간", 86400],
];
export const rangeSec = (r: string) => RANGES.find((x) => x[0] === r)?.[2] ?? 3600;
