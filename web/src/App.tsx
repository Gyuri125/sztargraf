import { useEffect, useMemo, useState } from "react";
import GraphCanvas from "./components/GraphCanvas";
import SearchBar from "./components/SearchBar";
import { EDGE_STYLE, type GraphFile } from "./types";
import { buildAdjacency, neighborhood, subgraph, topNodes } from "./utils/graphAlgo";

const OVERVIEW_SIZE = 60;

export default function App() {
  const [data, setData] = useState<GraphFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [hops, setHops] = useState<1 | 2>(1);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/graph.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setData)
      .catch((e) => setError(String(e)));
  }, []);

  const adj = useMemo(() => (data ? buildAdjacency(data.edges) : null), [data]);

  const view = useMemo(() => {
    if (!data || !adj) return null;
    const ids = focusId ? neighborhood(focusId, hops, adj) : topNodes(data, adj, OVERVIEW_SIZE);
    return subgraph(data, ids);
  }, [data, adj, focusId, hops]);

  if (error) return <div className="p-6 text-red-400">Could not load graph data: {error}</div>;
  if (!data || !view) return <div className="p-6 text-slate-400">Loading…</div>;

  const focusNode = focusId ? data.nodes.find((n) => n.id === focusId) : null;

  return (
    <div className="relative h-full w-full overflow-hidden">
      <GraphCanvas nodes={view.nodes} links={view.links} focusId={focusId} onNodeClick={setFocusId} />

      <header className="pointer-events-none absolute left-0 top-0 flex w-full flex-wrap items-start gap-3 p-4">
        <div className="pointer-events-auto rounded-lg bg-slate-900/90 px-4 py-2 shadow">
          <h1 className="text-lg font-semibold">Sztárgráf</h1>
          <p className="text-xs text-slate-400">
            {focusNode ? `${focusNode.name} · ${view.nodes.length} people` : `Overview · top ${view.nodes.length} connected stars`}
          </p>
        </div>
        <div className="pointer-events-auto">
          <SearchBar nodes={data.nodes} onSelect={setFocusId} />
        </div>
        {focusId && (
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
            <button onClick={() => setFocusId(null)} className="ml-2 rounded bg-slate-800 px-2 py-0.5 text-slate-300 hover:bg-slate-700">
              Back to overview
            </button>
          </div>
        )}
      </header>

      <footer className="pointer-events-none absolute bottom-0 left-0 p-4">
        <ul className="pointer-events-auto space-y-1 rounded-lg bg-slate-900/90 px-4 py-3 text-xs shadow">
          {Object.values(EDGE_STYLE).map((s) => (
            <li key={s.label} className="flex items-center gap-2">
              <span
                className="inline-block w-6 border-t-2"
                style={{ borderColor: s.color, borderStyle: s.dash ? "dashed" : "solid" }}
              />
              {s.label}
            </li>
          ))}
        </ul>
        {data.meta.mock && <p className="mt-2 text-xs text-amber-400">Showing mock data</p>}
      </footer>
    </div>
  );
}
