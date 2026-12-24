import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "./styles/tokens.css";
import "./styles/app.css";
import { api } from "./api/client";
import type { Meta } from "./api/types";
import { AppProvider, useHashRoute, usePoll } from "./hooks/useApp";
import { NAV, Sidebar, Topbar } from "./components/layout/Shell";
import { ErrorState, Loading } from "./components/ui";
import Overview from "./pages/Overview";
import Equipment from "./pages/Equipment";
import Alerts from "./pages/Alerts";
import Changes from "./pages/Changes";
import Impact from "./pages/Impact";
import Reports from "./pages/Reports";
import Collection from "./pages/Collection";

const PAGES: Record<string, (p: { args: string[]; query: URLSearchParams }) => JSX.Element> = {
  "": Overview, equipment: Equipment, alerts: Alerts, changes: Changes, impact: Impact, reports: Reports, collection: Collection,
};

function Routed() {
  const { path, args, query } = useHashRoute();
  const page = PAGES[path] ? path : "";
  const Page = PAGES[page];
  const label = NAV.find((n) => n.path === page)?.label || "";
  const ov = usePoll(() => api.overview(), []);
  const badges = { alerts: ov.data?.kpi?.integrity || 0 };
  useEffect(() => { document.title = `${label} · AlertLens`; }, [label]);
  return (
    <div className="shell">
      <Sidebar current={page} badges={badges} />
      <Topbar page={label} />
      <main className="main" key={page}><Page args={args} query={query} /></main>
    </div>
  );
}

function Root() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.meta().then(setMeta).catch((e) => setErr(e.message)); }, []);
  if (err) return <div style={{ padding: 40 }}><ErrorState title="콘솔 서버에 연결할 수 없습니다" detail={err} /></div>;
  if (!meta) return <Loading rows={3} />;
  return <AppProvider meta={meta}><Routed /></AppProvider>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><Root /></StrictMode>);
