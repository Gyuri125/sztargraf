import { useEffect, useMemo, useState } from "react";
import GraphCanvas from "./components/GraphCanvas";
import PathFinder from "./components/PathFinder";
import SearchBar from "./components/SearchBar";
import Sidebar from "./components/Sidebar";
import { EDGE_STYLE, type EdgeType, type GraphFile } from "./types";
import { applyReviews, fetchSavedReviews, loadLocalReviews } from "./utils/reviews";
import { buildAdjacency, isEntertainmentNode, neighborhood, shortestPath, subgraph, topNodes } from "./utils/graphAlgo";

const ALL_EDGE_TYPES = Object.keys(EDGE_STYLE) as EdgeType[];
const OVERVIEW_SIZES = [50, 150, 400, 1000];

export default function App() {
  const [data, setData] = useState<GraphFile | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Navigation history for focused networks (null = overview).
  const [history, setHistory] = useState<(string | null)[]>([null]);
  const [histIdx, setHistIdx] = useState(0);
  const focusId = history[histIdx] ?? null;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hops, setHops] = useState<1 | 2 | 3>(1);
  const [overviewSize, setOverviewSize] = useState(50);
  const [enabledTypes, setEnabledTypes] = useState<Set<EdgeType>>(() => new Set(ALL_EDGE_TYPES));
  const [showPathFinder, setShowPathFinder] = useState(false);
  const [pathQuery, setPathQuery] = useState<{ from: string; to: string } | null>(null);
  const [locateTarget, setLocateTarget] = useState<{ id: string; seq: number } | null>(null);
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);

  useEffect(() => {
    Promise.all([
      fetch(`${import.meta.env.BASE_URL}data/graph.json`).then((r) =>
        r.ok ? (r.json() as Promise<GraphFile>) : Promise.reject(new Error(`HTTP ${r.status}`)),
      ),
      fetchSavedReviews(),
    ])
      .then(([graph, saved]) => setData(applyReviews(graph, loadLocalReviews() ?? saved)))
      .catch((e) => setError(String(e)));
  }, []);

  const adj = useMemo(() => (data ? buildAdjacency(data.edges, enabledTypes) : null), [data, enabledTypes]);
  const degree = useMemo(() => {
    const m = new Map<string, number>();
    if (data) for (const e of data.edges) {
      m.set(e.source, (m.get(e.source) ?? 0) + 1);
      m.set(e.target, (m.get(e.target) ?? 0) + 1);
    }
    return m;
  }, [data]);
  const byId = useMemo(() => (data ? new Map(data.nodes.map((n) => [n.id, n])) : null), [data]);

  // Top connected entertainment/sports stars shown as quick-start chips in overview mode.
  const hubs = useMemo(() => {
    if (!data || !adj) return [];
    return [...data.nodes]
      .filter((n) => (adj.get(n.id)?.size ?? 0) >= 3 && isEntertainmentNode(n))
      .sort((a, b) => (adj.get(b.id)!.size * 25 + b.sitelinks) - (adj.get(a.id)!.size * 25 + a.sitelinks))
      .slice(0, 6);
  }, [data, adj]);

  const activePath = useMemo(() => {
    if (!adj || !pathQuery) return null;
    return shortestPath(pathQuery.from, pathQuery.to, adj);
  }, [adj, pathQuery]);

  const view = useMemo(() => {
    if (!data || !adj) return null;
    let ids: Set<string>;
    if (activePath) {
      ids = new Set(activePath);
      if (activePath.length <= 3) {
        for (const id of activePath) {
          for (const nb of adj.get(id) ?? []) ids.add(nb);
        }
      }
    } else if (focusId) {
      ids = neighborhood(focusId, hops, adj);
    } else {
      ids = topNodes(data, adj, overviewSize);
      for (const pid of pinnedIds) {
        ids.add(pid);
        for (const nb of adj.get(pid) ?? []) ids.add(nb);
      }
    }
    return { ids, ...subgraph(data, ids, enabledTypes) };
  }, [data, adj, focusId, hops, overviewSize, enabledTypes, activePath, pinnedIds]);

  const navigateFocus = (nextId: string | null) => {
    setPathQuery(null);
    setLocateTarget(null);
    if (nextId === focusId) {
      if (nextId) setSelectedId(nextId);
      return;
    }
    const nextHist = [...history.slice(0, histIdx + 1), nextId];
    setHistory(nextHist);
    setHistIdx(nextHist.length - 1);
    if (nextId) setSelectedId(nextId);
  };

  // Hover-dwell in SearchBar: stay on the big overview map, ensure the person is on it, and zoom straight to them.
  const locateOnMap = (id: string) => {
    setPathQuery(null);
    setSelectedId(null);
    if (focusId !== null) {
      const nextHist = [...history.slice(0, histIdx + 1), null];
      setHistory(nextHist);
      setHistIdx(nextHist.length - 1);
    }
    setPinnedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setLocateTarget({ id, seq: Date.now() });
  };

  const goBack = () => {
    if (histIdx <= 0) return;
    setPathQuery(null);
    const nextIdx = histIdx - 1;
    setHistIdx(nextIdx);
    const target = history[nextIdx];
    if (target) setSelectedId(target);
  };

  const goForward = () => {
    if (histIdx >= history.length - 1) return;
    setPathQuery(null);
    const nextIdx = histIdx + 1;
    setHistIdx(nextIdx);
    const target = history[nextIdx];
    if (target) setSelectedId(target);
  };

  const toggleType = (t: EdgeType) => {
    setEnabledTypes((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
  };

  if (error) return <div className="p-6 text-red-400">Could not load graph data: {error}</div>;
  if (!data || !view || !byId) return <div className="p-6 text-slate-400">Loading…</div>;

  // Single click: show profile sidebar (if node is off-screen, e.g. clicked from sidebar, dive into it).
  const select = (id: string) => {
    setSelectedId(id);
    if (!view.ids.has(id)) navigateFocus(id);
  };

  // Double click (or search / "Show their network"): dive into that person's family & relationship tree.
  const focus = (id: string) => {
    navigateFocus(id);
  };

  const focusNode = focusId ? byId.get(focusId) ?? null : null;
  const canBack = histIdx > 0;
  const canForward = histIdx < history.length - 1;

  // Recent visited people trail (last 4 non-null entries up to current index).
  const trail = history
    .slice(0, histIdx + 1)
    .map((id, idx) => ({ id, idx }))
    .filter((x): x is { id: string; idx: number } => x.id !== null)
    .slice(-4);

  return (
    <div className="relative h-full w-full overflow-hidden">
      <GraphCanvas
        nodes={view.nodes}
        links={view.links}
        focusId={selectedId ?? focusId}
        locateTarget={locateTarget}
        highlightPath={activePath}
        onNodeClick={select}
        onNodeDoubleClick={focus}
      />

      <header
        className="pointer-events-none absolute left-0 top-0 flex flex-col gap-2 p-4"
        style={{ right: selectedId ? "23rem" : 0 }}
      >
        <div className="flex flex-wrap items-start gap-2.5">
          <div className="pointer-events-auto rounded-lg glass px-4 py-2 shadow">
            <h1 className="title-gradient text-xl font-bold tracking-tight">Sztárgráf</h1>
            <p className="text-xs text-slate-400">
              {activePath
                ? `Shortest path: ${activePath.length - 1} steps`
                : focusNode
                  ? `${focusNode.name}'s tree · ${view.nodes.length} of ${data.nodes.length} people`
                  : `Showing ${view.nodes.length} of ${data.nodes.length} people`}
            </p>
          </div>

          <div className="pointer-events-auto">
            <SearchBar nodes={data.nodes} degree={degree} onSelect={focus} onLocateOnMap={locateOnMap} />
          </div>

          {(canBack || canForward) && (
            <div className="pointer-events-auto flex items-center gap-1 rounded-lg glass p-1.5 text-sm shadow">
              <button
                disabled={!canBack}
                onClick={goBack}
                title="Back"
                className="rounded px-2 py-0.5 text-slate-200 hover:bg-slate-800 disabled:opacity-30"
              >
                ← Back
              </button>
              <button
                disabled={!canForward}
                onClick={goForward}
                title="Forward"
                className="rounded px-2 py-0.5 text-slate-200 hover:bg-slate-800 disabled:opacity-30"
              >
                →
              </button>
            </div>
          )}

          {focusId && !activePath ? (
            <div className="pointer-events-auto flex items-center gap-1.5 rounded-lg glass px-3 py-2 text-sm shadow">
              <span className="text-slate-400">Depth</span>
              {([1, 2, 3] as const).map((h) => (
                <button
                  key={h}
                  onClick={() => setHops(h)}
                  className={`rounded px-2 py-0.5 ${hops === h ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}
                >
                  {h}
                </button>
              ))}
              <button
                onClick={() => navigateFocus(null)}
                className="ml-1.5 rounded bg-slate-800 px-2 py-0.5 text-slate-300 hover:bg-slate-700"
              >
                Overview
              </button>
            </div>
          ) : !activePath ? (
            <div className="pointer-events-auto flex items-center gap-1.5 rounded-lg glass px-3 py-2 text-sm shadow">
              <span className="text-slate-400">People</span>
              {OVERVIEW_SIZES.map((s) => (
                <button
                  key={s}
                  onClick={() => setOverviewSize(s)}
                  className={`rounded px-2 py-0.5 ${overviewSize === s ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}
                >
                  {s >= data.nodes.length ? "All" : s}
                </button>
              ))}
            </div>
          ) : null}

          <button
            onClick={() => setShowPathFinder((v) => !v)}
            className={`pointer-events-auto rounded-lg px-3 py-2 text-sm font-medium shadow ${
              showPathFinder || pathQuery ? "bg-amber-500 text-slate-950" : "glass text-slate-200 hover:bg-slate-800"
            }`}
          >
            Find path
          </button>
        </div>

        {/* Breadcrumb trail when diving between people */}
        {trail.length > 0 && !activePath && (
          <div className="pointer-events-auto flex flex-wrap items-center gap-1 self-start rounded-lg glass px-3 py-1 text-xs text-slate-400">
            <button onClick={() => navigateFocus(null)} className="hover:text-slate-200">
              Overview
            </button>
            {trail.map((item) => {
              const isCurrent = item.idx === histIdx;
              return (
                <span key={`${item.id}-${item.idx}`} className="flex items-center gap-1">
                  <span>/</span>
                  <button
                    onClick={() => {
                      setHistIdx(item.idx);
                      setSelectedId(item.id);
                    }}
                    className={isCurrent ? "font-medium text-sky-300" : "hover:text-slate-200"}
                  >
                    {byId.get(item.id)?.name ?? item.id}
                  </button>
                </span>
              );
            })}
          </div>
        )}

        {/* Quick-jump famous hubs in overview mode */}
        {!focusId && !activePath && hubs.length > 0 && (
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 self-start">
            <span className="text-[11px] text-slate-500">Jump to:</span>
            {hubs.map((h) => (
              <button
                key={h.id}
                onClick={() => focus(h.id)}
                className="rounded-full border border-slate-800 bg-slate-900/85 px-2.5 py-0.5 text-xs text-slate-300 hover:border-sky-500 hover:text-white"
              >
                {h.name}
              </button>
            ))}
          </div>
        )}

        {showPathFinder && (
          <div className="pointer-events-auto self-start">
            <PathFinder
              nodes={data.nodes}
              path={activePath}
              searched={pathQuery !== null}
              onSearch={(from, to) => setPathQuery({ from, to })}
              onClear={() => setPathQuery(null)}
              onSelectNode={select}
            />
          </div>
        )}
      </header>

      <footer className="pointer-events-none absolute bottom-0 left-0 flex flex-col items-start gap-2 p-4">
        <div className="pointer-events-auto rounded-lg glass px-3 py-2.5 text-xs shadow">
          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Filter edges</div>
          <ul className="space-y-1">
            {ALL_EDGE_TYPES.map((t) => {
              const s = EDGE_STYLE[t];
              const on = enabledTypes.has(t);
              return (
                <li key={t}>
                  <button
                    onClick={() => toggleType(t)}
                    className={`flex w-full items-center gap-2 rounded px-1 py-0.5 text-left transition ${
                      on ? "text-slate-200 hover:bg-slate-800" : "text-slate-500 line-through opacity-50 hover:opacity-80"
                    }`}
                  >
                    <span
                      className="inline-block w-6 border-t-2"
                      style={{ borderColor: s.color, borderStyle: s.dash ? "dashed" : "solid" }}
                    />
                    {s.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="rounded glass px-2.5 py-1 text-[11px] text-slate-400">
          Click: profile · Double-click: open family tree · <a href="#/debug" className="pointer-events-auto text-sky-400 hover:underline">review photos</a>
        </div>
        {data.meta.mock && <p className="text-xs text-amber-400">Showing mock data</p>}
      </footer>

      {selectedId && (
        <Sidebar
          data={data}
          nodeId={selectedId}
          focused={focusId === selectedId}
          onSelect={select}
          onFocus={focus}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}
