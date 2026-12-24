import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../api/client";
import type { Health, Meta } from "../api/types";

interface AppState {
  meta: Meta;
  health: Health | null;
  range: string;
  setRange: (r: string) => void;
  refresh: number;
  setRefresh: (s: number) => void;
  tick: number;
  refreshNow: () => void;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ meta, children }: { meta: Meta; children: ReactNode }) {
  const [range, setRangeS] = useState(() => localStorage.getItem("al.range") || "1h");
  const [refresh, setRefreshS] = useState(() => Number(localStorage.getItem("al.refresh") || 15));
  const [tick, setTick] = useState(0);
  const [health, setHealth] = useState<Health | null>(null);

  const setRange = (r: string) => { localStorage.setItem("al.range", r); setRangeS(r); setTick((t) => t + 1); };
  const setRefresh = (s: number) => { localStorage.setItem("al.refresh", String(s)); setRefreshS(s); };
  const refreshNow = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!refresh) return;
    const id = setInterval(() => setTick((t) => t + 1), refresh * 1000);
    return () => clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    let alive = true;
    api.health().then((h) => alive && setHealth(h)).catch(() => alive && setHealth({
      prometheus: { ok: false, error: "콘솔 서버 응답 없음" }, alertmanager: { ok: false, error: "콘솔 서버 응답 없음" }, recorder: { ok: false },
    }));
    return () => { alive = false; };
  }, [tick]);

  const value = useMemo(() => ({ meta, health, range, setRange, refresh, setRefresh, tick, refreshNow }), [meta, health, range, refresh, tick]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error("AppProvider 밖에서 사용됨");
  return v;
}

/** 전역 갱신 주기(tick)에 맞춰 데이터를 다시 읽는다. 이전 값은 갱신 중에도 유지한다. */
export function usePoll<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const { tick } = useApp();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  useEffect(() => {
    const my = ++seq.current;
    setLoading(true);
    fn().then((d) => { if (my === seq.current) { setData(d); setError(null); } })
      .catch((e) => { if (my === seq.current) setError(e.message || String(e)); })
      .finally(() => { if (my === seq.current) setLoading(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, ...deps]);
  return { data, error, loading };
}

/** 해시 라우터: #/path?key=value */
export function useHashRoute() {
  const parse = () => {
    const raw = location.hash.replace(/^#\/?/, "");
    const [p, q] = raw.split("?");
    const parts = p.split("/").filter(Boolean);
    return { path: parts[0] || "", args: parts.slice(1).map(decodeURIComponent), query: new URLSearchParams(q || "") };
  };
  const [r, setR] = useState(parse);
  useEffect(() => {
    const on = () => setR(parse());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return r;
}

export function go(path: string) { location.hash = `#/${path}`; }
