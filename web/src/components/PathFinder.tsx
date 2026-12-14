import { useMemo, useState } from "react";
import type { GraphNode } from "../types";

interface Props {
  nodes: GraphNode[];
  path: string[] | null;
  searched: boolean;
  onSearch: (fromId: string, toId: string) => void;
  onClear: () => void;
  onSelectNode: (id: string) => void;
}

function Picker({
  label,
  nodes,
  selected,
  onPick,
}: {
  label: string;
  nodes: GraphNode[];
  selected: GraphNode | null;
  onPick: (n: GraphNode | null) => void;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);

  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return nodes
      .filter((n) => n.name.toLowerCase().includes(s))
      .sort((a, b) => b.sitelinks - a.sitelinks)
      .slice(0, 6);
  }, [q, nodes]);

  return (
    <div className="relative">
      <input
        value={selected ? selected.name : q}
        onChange={(e) => {
          onPick(null);
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={label}
        className="w-40 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs outline-none focus:border-amber-400"
      />
      {open && matches.length > 0 && !selected && (
        <ul className="absolute z-30 mt-1 w-48 overflow-hidden rounded border border-slate-700 bg-slate-900 shadow-xl">
          {matches.map((n) => (
            <li key={n.id}>
              <button
                className="w-full px-2.5 py-1.5 text-left text-xs hover:bg-slate-800"
                onMouseDown={() => {
                  onPick(n);
                  setQ("");
                  setOpen(false);
                }}
              >
                {n.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function PathFinder({ nodes, path, searched, onSearch, onClear, onSelectNode }: Props) {
  const [from, setFrom] = useState<GraphNode | null>(null);
  const [to, setTo] = useState<GraphNode | null>(null);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  return (
    <div className="rounded-lg glass animate-fade-up p-2.5 text-xs shadow-lg">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-amber-300">Pathfinder</span>
        <Picker label="From celebrity…" nodes={nodes} selected={from} onPick={setFrom} />
        <span className="text-slate-500">→</span>
        <Picker label="To celebrity…" nodes={nodes} selected={to} onPick={setTo} />
        <button
          disabled={!from || !to}
          onClick={() => from && to && onSearch(from.id, to.id)}
          className="rounded bg-amber-500 px-2.5 py-1 font-medium text-slate-950 hover:bg-amber-400 disabled:opacity-40"
        >
          Find
        </button>
        {(searched || from || to) && (
          <button
            onClick={() => {
              setFrom(null);
              setTo(null);
              onClear();
            }}
            className="rounded bg-slate-800 px-2 py-1 text-slate-300 hover:bg-slate-700"
          >
            Clear
          </button>
        )}
      </div>

      {searched && (
        <div className="mt-2 border-t border-slate-800 pt-2">
          {path ? (
            <div className="flex flex-wrap items-center gap-1 text-slate-200">
              <span className="mr-1 text-amber-300">{path.length - 1} step{path.length - 1 === 1 ? "" : "s"}:</span>
              {path.map((id, i) => (
                <span key={id} className="flex items-center gap-1">
                  {i > 0 && <span className="text-slate-500">→</span>}
                  <button className="text-sky-300 hover:underline" onClick={() => onSelectNode(id)}>
                    {byId.get(id)?.name ?? id}
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <span className="text-slate-400">No connection found with the current edge filters.</span>
          )}
        </div>
      )}
    </div>
  );
}
