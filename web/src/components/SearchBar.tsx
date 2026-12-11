import { useMemo, useState } from "react";
import type { GraphNode } from "../types";

interface Props {
  nodes: GraphNode[];
  onSelect: (id: string) => void;
}

export default function SearchBar({ nodes, onSelect }: Props) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return nodes
      .filter((n) => n.name.toLowerCase().includes(q))
      .sort((a, b) => b.sitelinks - a.sitelinks)
      .slice(0, 8);
  }, [query, nodes]);

  return (
    <div className="relative w-72">
      <input
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Search a celebrity…"
        className="w-full rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-2 text-sm outline-none focus:border-sky-500"
      />
      {open && matches.length > 0 && (
        <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-xl">
          {matches.map((n) => (
            <li key={n.id}>
              <button
                className="flex w-full items-baseline justify-between px-3 py-2 text-left text-sm hover:bg-slate-800"
                onMouseDown={() => {
                  onSelect(n.id);
                  setQuery("");
                  setOpen(false);
                }}
              >
                <span>{n.name}</span>
                <span className="text-xs text-slate-500">{n.roles[0]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
