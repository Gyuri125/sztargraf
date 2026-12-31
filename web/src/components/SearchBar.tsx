import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_FOCUS, type GraphNode } from "../types";

interface Props {
  nodes: GraphNode[];
  degree?: Map<string, number>;
  onSelect: (id: string) => void;
}

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function score(name: string, q: string): number {
  const n = norm(name);
  if (n === q) return 100;
  if (n.startsWith(q)) return 60;
  if (n.split(/[\s\-.']+/).some((w) => w.startsWith(q))) return 40;
  if (n.includes(q)) return 20;
  // loose "all tokens present" match, e.g. "pitt brad"
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((t) => n.includes(t))) return 15;
  return 0;
}

function Highlight({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const i = norm(text).indexOf(q);
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded bg-sky-500/30 px-0 text-sky-100">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

export default function SearchBar({ nodes, degree, onSelect }: Props) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const q = norm(query.trim());
  const matches = useMemo(() => {
    if (!q) return [];
    return nodes
      .map((n) => ({ n, s: score(n.name, q) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || (degree?.get(b.n.id) ?? 0) - (degree?.get(a.n.id) ?? 0) || b.n.sitelinks - a.n.sitelinks)
      .slice(0, 8)
      .map((x) => x.n);
  }, [q, nodes, degree]);

  useEffect(() => setActive(0), [q]);

  // "/" focuses the search box from anywhere
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement?.tagName !== "INPUT") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pick = (n: GraphNode) => {
    onSelect(n.id);
    setQuery("");
    setOpen(false);
    inputRef.current?.blur();
  };

  return (
    <div className="relative w-80">
      <div className="glass flex items-center gap-2 rounded-xl px-3 py-2 shadow-lg transition focus-within:border-sky-500/60 focus-within:shadow-sky-500/10">
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" strokeLinecap="round" />
        </svg>
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, matches.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter" && matches[active]) {
              pick(matches[active]);
            } else if (e.key === "Escape") {
              setOpen(false);
              inputRef.current?.blur();
            }
          }}
          placeholder={`Search ${nodes.length} celebrities…  ( / )`}
          className="w-full bg-transparent text-sm outline-none placeholder:text-slate-500"
        />
        {query && (
          <button className="text-slate-500 hover:text-slate-200" onMouseDown={() => setQuery("")} aria-label="Clear">
            ✕
          </button>
        )}
      </div>

      {open && q && (
        <ul className="glass animate-fade-up absolute z-30 mt-2 w-full overflow-hidden rounded-xl shadow-2xl">
          {matches.length === 0 && <li className="px-3 py-3 text-sm text-slate-500">No match for “{query}”</li>}
          {matches.map((n, i) => (
            <li key={n.id}>
              <button
                className={`flex w-full items-center gap-3 px-3 py-2 text-left transition ${i === active ? "bg-sky-500/15" : "hover:bg-slate-800/70"}`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={() => pick(n)}
              >
                {n.imageUrl ? (
                  <img
                    src={n.imageUrl}
                    alt=""
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="h-9 w-9 shrink-0 rounded-full border border-slate-700 object-cover"
                    style={{ objectPosition: `${(n.imageFocus ?? DEFAULT_FOCUS).x * 100}% ${(n.imageFocus ?? DEFAULT_FOCUS).y * 100}%` }}
                  />
                ) : (
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-700 bg-slate-800 text-xs font-semibold text-slate-400">
                    {n.name.split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-slate-100">
                    <Highlight text={n.name} q={q} />
                  </div>
                  <div className="truncate text-xs text-slate-500">
                    {[n.roles[0], n.birthYear && `b. ${n.birthYear}`].filter(Boolean).join(" · ")}
                  </div>
                </div>
                {degree && <span className="shrink-0 rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400">{degree.get(n.id) ?? 0} links</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
