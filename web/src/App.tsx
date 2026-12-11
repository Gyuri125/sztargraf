import { useEffect, useMemo, useState } from "react";
import GraphCanvas from "./components/GraphCanvas";
import PathFinder from "./components/PathFinder";
import SearchBar from "./components/SearchBar";
import Sidebar from "./components/Sidebar";
import { EDGE_STYLE, type EdgeType, type GraphFile } from "./types";
import { buildAdjacency, neighborhood, shortestPath, subgraph, topNodes } from "./utils/graphAlgo";

const ALL_EDGE_TYPES = Object.keys(EDGE_STYLE) as EdgeType[];
const OVERVIEW_SIZES = [25, 50, 100, 200];

export default function App() {
  const [data, setData] = useState<GraphFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hops, setHops] = useState<1 | 2>(1);
  const [overviewSize, setOverviewSize] = useState(50);
  const [enabledTypes, setEnabledTypes] = useState<Set<EdgeType>>(() => new Set(ALL_EDGE_TYPES));
  const [showPathFinder, setShowPathFinder] = useState(false);
  const [pathQuery, setPathQuery] = useState<{ from: string; to: string } | null>(null);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/graph.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setData)
      .catch((e) => setError(String(e)));
  }, []);

  const adj = useMemo(() => (data ? buildAdjacency(data.edges, enabledTypes) : null), [data, enabledTypes]);

  const activePath = useMemo(() => {
    if (!adj || !pathQuery) return null;
    return shortestPath(pathQuery.from, pathQuery.to, adj);
  }, [adj, pathQuery]);

  const view = useMemo(() => {
    if (!data || !adj) return null;
    let ids: Set<string>;
    if (activePath) {
      ids = new Set(activePath);
      // Include 1-hop context around the path endpoints if it's very short, otherwise just the chain.
      if (activePath.length <= 3) {
        for (const id of activePath) {
          for (const nb of adj.get(id) ?? []) ids.add(nb);
        }
      }
    } else if (focusId) {
      ids = neighborhood(focusId, hops, adj);
    } else {
      ids = topNodes(data, adj, overviewSize);
    }
    return { ids, ...subgraph(data, ids, enabledTypes) };
  }, [data, adj, focusId, hops, overviewSize, enabledTypes, activePath]);

  const toggleType = (t: EdgeType) => {
    setEnabledTypes((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
  };

  if (error) return <div className="p-6 text-red-400">Could not load graph data: {error}</div>;
  if (!data || !view) return <div className="p-6 text-slate-400">Loading…</div>;

  const select = (id: string) => {
    setSelectedId(id);
    if (!view.ids.has(id)) {
      setPathQuery(null);
      setFocusId(id);
    }
  };
  const focus = (id: string) => {
    setPathQuery(null);
    setSelectedId(id);
    setFocusId(id);
  };
  const focusNode = focusId ? data.nodes.find((n) => n.id === focusId) : null;

  return (
    <div className="relative h-full w-full overflow-hidden">
      <GraphCanvas
        nodes={view.nodes}
        links={view.links}
        focusId={selectedId}
        highlightPath={activePath}
        onNodeClick={select}
      />

      <header
        className="pointer-events-none absolute left-0 top-0 flex flex-col gap-2 p-4"
        style={{ right: selectedId ? "22rem" : 0 }}
      >
        <div className="flex flex-wrap items-start gap-3">
          <div className="pointer-events-auto rounded-lg bg-slate-900/90 px-4 py-2 shadow">
            <h1 className="text-lg font-semibold">Sztárgráf</h1>
            <p className="text-xs text-slate-400">
              {activePath
                ? `Shortest path: ${activePath.length - 1} steps`
                : focusNode
                  ? `${focusNode.name}'s network · ${view.nodes.length} of ${data.nodes.length} people`
                  : `Showing ${view.nodes.length} of ${data.nodes.length} people`}
            </p>
          </div>

          <div className="pointer-events-auto">
            <SearchBar nodes={data.nodes} onSelect={focus} />
          </div>

          {focusId && !activePath ? (
            <div className="pointer-events-auto flex items-center gap-2 rounded-lg bg-slate-900/90 px-3 py-2 text-sm shadow">
              <span className="text-slate-400">Depth</span>
              {([1, 2] as const).map((h) => (
                <button
                  key={h}
                  onClick={() => setHops(h)}
                  className={`rounded px-2 py-0.5 ${hops === h ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}
                >
                  {h} hop{h > 1 ? "s" : ""}
                </button>
              ))}
              <button
                onClick={() => setFocusId(null)}
                className="ml-2 rounded bg-slate-800 px-2 py-0.5 text-slate-300 hover:bg-slate-700"
              >
                Back to overview
              </button>
            </div>
          ) : !activePath ? (
            <div className="pointer-events-auto flex items-center gap-1.5 rounded-lg bg-slate-900/90 px-3 py-2 text-sm shadow">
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
              showPathFinder || pathQuery ? "bg-amber-500 text-slate-950" : "bg-slate-900/90 text-slate-200 hover:bg-slate-800"
            }`}
          >
            Find path
          </button>
        </div>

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

      <footer className="pointer-events-none absolute bottom-0 left-0 p-4">
        <div className="pointer-events-auto rounded-lg bg-slate-900/90 px-3 py-2.5 text-xs shadow">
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
        {data.meta.mock && <p className="mt-2 text-xs text-amber-400">Showing mock data</p>}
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
