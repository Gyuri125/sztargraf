import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_FOCUS, type GraphNode } from "../types";

interface Props {
  nodes: GraphNode[];
  degree?: Map<string, number>;
  /** Clicking a result isolates/opens that celebrity's highlighted tree. */
  onSelect: (id: string) => void;
  /** Dwelling on a result (3s hover, or clicking the locate button) zooms into them on the big map. */
  onLocateOnMap?: (id: string) => void;
}

const DWELL_MS = 3000;
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function score(name: string, q: string): number {
  const n = norm(name);
  if (n === q) return 100;
  if (n.startsWith(q)) return 60;
  if (n.split(/[\s\-.']+/).some((w) => w.startsWith(q))) return 40;
  if (n.includes(q)) return 20;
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

export default function SearchBar({ nodes, degree, onSelect, onLocateOnMap }: Props) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [dwellingId, setDwellingId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dwellTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const cancelDwell = () => {
    if (dwellTimerRef.current !== null) {
      clearTimeout(dwellTimerRef.current);
      dwellTimerRef.current = null;
    }
    setDwellingId(null);
  };

  useEffect(() => {
    setActive(0);
    cancelDwell();
  }, [q]);

  useEffect(() => () => cancelDwell(), []);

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
    cancelDwell();
    onSelect(n.id);
    setQuery("");
    setOpen(false);
    inputRef.current?.blur();
  };

  const locate = (n: GraphNode) => {
    cancelDwell();
    onLocateOnMap?.(n.id);
    setOpen(false);
    inputRef.current?.blur();
  };

  const startDwell = (n: GraphNode) => {
    if (!onLocateOnMap) return;
    cancelDwell();
    setDwellingId(n.id);
    dwellTimerRef.current = setTimeout(() => {
      locate(n);
    }, DWELL_MS);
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
          onBlur={() =>
            setTimeout(() => {
              cancelDwell();
              setOpen(false);
            }, 180)
          }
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
              cancelDwell();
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
        <div
          className="glass animate-fade-up absolute z-30 mt-2 w-full overflow-hidden rounded-xl shadow-2xl"
          onMouseLeave={cancelDwell}
        >
          <ul>
            {matches.length === 0 && <li className="px-3 py-3 text-sm text-slate-500">No match for “{query}”</li>}
            {matches.map((n, i) => {
              const isDwelling = dwellingId === n.id;
              return (
                <li key={n.id} className="relative">
                  <div
                    className={`flex w-full items-center gap-2.5 px-3 py-2 text-left transition ${
                      i === active ? "bg-sky-500/15" : "hover:bg-slate-800/70"
                    }`}
                    onMouseEnter={() => {
                      setActive(i);
                      startDwell(n);
                    }}
                    onMouseLeave={() => {
                      if (dwellingId === n.id) cancelDwell();
                    }}
                  >
                    <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onMouseDown={() => pick(n)}>
                      {n.imageUrl ? (
                        <img
                          src={n.imageUrl}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="h-9 w-9 shrink-0 rounded-full border border-slate-700 object-cover"
                          style={{
                            objectPosition: `${(n.imageFocus ?? DEFAULT_FOCUS).x * 100}% ${(n.imageFocus ?? DEFAULT_FOCUS).y * 100}%`,
                          }}
                        />
                      ) : (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-700 bg-slate-800 text-xs font-semibold text-slate-400">
                          {n.name
                            .split(/\s+/)
                            .slice(0, 2)
                            .map((p) => p[0])
                            .join("")
                            .toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm text-slate-100">
                          <Highlight text={n.name} q={q} />
                        </div>
                        <div className="truncate text-xs text-slate-500">
                          {isDwelling ? (
                            <span className="text-sky-300">Zooming on map…</span>
                          ) : (
                            [n.roles[0], n.birthYear && `b. ${n.birthYear}`].filter(Boolean).join(" · ")
                          )}
                        </div>
                      </div>
                    </button>
                    {onLocateOnMap && (
                      <button
                        title="Zoom to person on the big map"
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          locate(n);
                        }}
                        className="shrink-0 rounded-lg border border-slate-700/80 bg-slate-800/80 px-1.5 py-1 text-[11px] text-slate-300 hover:border-sky-400 hover:text-sky-200"
                      >
                        ◎
                      </button>
                    )}
                    {degree && (
                      <span className="shrink-0 rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400">
                        {degree.get(n.id) ?? 0}
                      </span>
                    )}
                  </div>
                  {/* Smooth dwell-to-locate progress bar */}
                  {isDwelling && (
                    <div className="pointer-events-none absolute bottom-0 left-0 h-0.5 w-full bg-slate-800">
                      <div className="animate-dwell-bar h-full bg-sky-400" />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {matches.length > 0 && onLocateOnMap && (
            <div className="border-t border-slate-800/80 bg-slate-950/60 px-3 py-1.5 text-[10px] text-slate-500">
              Click: open tree · Hold 3s (or ◎): zoom on big map
            </div>
          )}
        </div>
      )}
    </div>
  );
}
