import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_FOCUS, type GraphFile, type GraphNode, type ImageReviews } from "./types";
import { fetchSavedReviews, loadLocalReviews, saveLocalReviews, saveToDisk } from "./utils/reviews";

type Filter = "pending" | "approved" | "rejected" | "all" | "nophoto";
const PAGE = 48;

function Card({
  node,
  review,
  onChange,
}: {
  node: GraphNode;
  review: ImageReviews[string] | undefined;
  onChange: (patch: ImageReviews[string] | null) => void;
}) {
  const [dim, setDim] = useState<{ w: number; h: number } | null>(null);
  const fx = review?.x ?? DEFAULT_FOCUS.x;
  const fy = review?.y ?? DEFAULT_FOCUS.y;
  const status = review?.status;
  const landscape = dim ? dim.w > dim.h : false;
  const portrait = dim ? dim.h > dim.w : false;

  // Crop square drawn over the full photo, same maths as the canvas.
  const box = dim
    ? (() => {
        const s = Math.min(dim.w, dim.h);
        return {
          left: ((dim.w - s) * fx) / dim.w,
          top: ((dim.h - s) * fy) / dim.h,
          w: s / dim.w,
          h: s / dim.h,
        };
      })()
    : null;

  const ring = status === "approved" ? "border-emerald-500/70" : status === "rejected" ? "border-red-500/70" : "border-slate-700";

  return (
    <div className={`glass rounded-xl border-2 p-3 ${ring}`}>
      <div className="mb-2 truncate text-sm font-medium" title={node.name}>
        {node.name}
      </div>
      {node.imageUrl ? (
        <div className="flex items-start gap-3">
          <div className="h-24 w-24 shrink-0 overflow-hidden rounded-full border border-slate-600 bg-slate-800">
            <img
              src={node.imageUrl}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
              style={{ objectPosition: `${fx * 100}% ${fy * 100}%` }}
            />
          </div>
          <div className="relative inline-block max-h-24 overflow-hidden rounded border border-slate-700">
            <img
              src={node.imageUrl}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              className="block max-h-24 max-w-[7rem] object-contain"
              onLoad={(e) => setDim({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            />
            {box && (
              <div
                className="pointer-events-none absolute border-2 border-sky-400/90"
                style={{ left: `${box.left * 100}%`, top: `${box.top * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="flex h-24 items-center justify-center rounded bg-slate-800/60 text-xs text-slate-500">no photo</div>
      )}

      {node.imageUrl && (
        <div className="mt-2 space-y-1 text-[11px] text-slate-400">
          {(portrait || !dim) && (
            <label className="flex items-center gap-2">
              <span className="w-10">↕ crop</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={fy}
                onChange={(e) => onChange({ status: status ?? "approved", x: fx, y: Number(e.target.value) })}
                className="flex-1 accent-sky-400"
              />
            </label>
          )}
          {landscape && (
            <label className="flex items-center gap-2">
              <span className="w-10">↔ crop</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={fx}
                onChange={(e) => onChange({ status: status ?? "approved", x: Number(e.target.value), y: fy })}
                className="flex-1 accent-sky-400"
              />
            </label>
          )}
          <div className="flex gap-1.5 pt-1">
            <button
              onClick={() => onChange({ status: "approved", x: fx, y: fy })}
              className={`flex-1 rounded py-1 font-medium ${status === "approved" ? "bg-emerald-500 text-slate-950" : "bg-slate-800 text-emerald-300 hover:bg-emerald-500/20"}`}
            >
              ✓ OK
            </button>
            <button
              onClick={() => onChange({ status: "rejected" })}
              className={`flex-1 rounded py-1 font-medium ${status === "rejected" ? "bg-red-500 text-white" : "bg-slate-800 text-red-300 hover:bg-red-500/20"}`}
            >
              ✗ Bad
            </button>
            <button onClick={() => onChange(null)} title="Reset" className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700">
              ↺
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Debug() {
  const [data, setData] = useState<GraphFile | null>(null);
  const [reviews, setReviews] = useState<ImageReviews>({});
  const [filter, setFilter] = useState<Filter>("pending");
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState("");
  const [saveState, setSaveState] = useState<"idle" | "saved" | "local">("idle");
  const loaded = useRef(false);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/graph.json`).then((r) => r.json()).then(setData);
    fetchSavedReviews().then((saved) => {
      setReviews(loadLocalReviews() ?? saved);
      loaded.current = true;
    });
  }, []);

  // Autosave: localStorage always, disk when the dev server is running.
  useEffect(() => {
    if (!loaded.current) return;
    saveLocalReviews(reviews);
    const t = setTimeout(async () => setSaveState((await saveToDisk(reviews)) ? "saved" : "local"), 500);
    return () => clearTimeout(t);
  }, [reviews]);

  const counts = useMemo(() => {
    const c = { approved: 0, rejected: 0, pending: 0, nophoto: 0 };
    for (const n of data?.nodes ?? []) {
      if (!n.imageUrl) c.nophoto++;
      else if (reviews[n.id]?.status === "approved") c.approved++;
      else if (reviews[n.id]?.status === "rejected") c.rejected++;
      else c.pending++;
    }
    return c;
  }, [data, reviews]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.nodes ?? [])
      .filter((n) => {
        const st = reviews[n.id]?.status;
        if (filter === "nophoto") return !n.imageUrl;
        if (filter === "all") return true;
        if (!n.imageUrl) return false;
        return filter === "pending" ? !st : st === filter;
      })
      .filter((n) => !q || n.name.toLowerCase().includes(q))
      .sort((a, b) => b.sitelinks - a.sitelinks);
  }, [data, reviews, filter, query]);

  useEffect(() => setPage(0), [filter, query]);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const slice = list.slice(page * PAGE, (page + 1) * PAGE);

  const update = (id: string, patch: ImageReviews[string] | null) =>
    setReviews((prev) => {
      const next = { ...prev };
      if (patch === null) delete next[id];
      else next[id] = patch;
      return next;
    });

  const approvePage = () =>
    setReviews((prev) => {
      const next = { ...prev };
      for (const n of slice) if (n.imageUrl && !next[n.id]) next[n.id] = { status: "approved" };
      return next;
    });

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(reviews, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "image_reviews.json";
    a.click();
  };

  if (!data) return <div className="p-6 text-slate-400">Loading…</div>;

  const tab = (f: Filter, label: string, n: number) => (
    <button
      key={f}
      onClick={() => setFilter(f)}
      className={`rounded-lg px-3 py-1.5 text-sm ${filter === f ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}
    >
      {label} <span className="opacity-70">{n}</span>
    </button>
  );

  return (
    <div className="h-full overflow-y-auto p-5">
      <div className="mx-auto max-w-7xl">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <h1 className="title-gradient text-2xl font-bold">Image review</h1>
          <a href={import.meta.env.BASE_URL} className="rounded-lg bg-slate-800 px-3 py-1.5 text-sm hover:bg-slate-700">
            ← Back to graph
          </a>
          <span className="text-xs text-slate-500">
            {saveState === "saved" && "✓ saved to web/public/data/image_reviews.json"}
            {saveState === "local" && "saved in this browser only – use Export to keep it"}
          </span>
          <div className="ml-auto flex gap-2">
            <button onClick={approvePage} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium hover:bg-emerald-500">
              Approve all unreviewed on this page
            </button>
            <button onClick={exportJson} className="rounded-lg bg-slate-800 px-3 py-1.5 text-sm hover:bg-slate-700">
              Export JSON
            </button>
          </div>
        </div>

        <p className="mb-3 text-sm text-slate-400">
          The circle is exactly how the avatar appears in the graph; the blue box shows which part of the original photo it uses.
          Drag the crop slider until the face is fully inside, or mark the photo as bad (it is then replaced by initials).
        </p>

        <div className="mb-4 flex flex-wrap items-center gap-2">
          {tab("pending", "To review", counts.pending)}
          {tab("approved", "Approved", counts.approved)}
          {tab("rejected", "Bad", counts.rejected)}
          {tab("nophoto", "No photo", counts.nophoto)}
          {tab("all", "All", data.nodes.length)}
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by name…"
            className="glass ml-2 rounded-lg px-3 py-1.5 text-sm outline-none focus:border-sky-500"
          />
        </div>

        <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
          {slice.map((n) => (
            <Card key={n.id} node={n} review={reviews[n.id]} onChange={(p) => update(n.id, p)} />
          ))}
        </div>
        {slice.length === 0 && <p className="mt-10 text-center text-slate-500">Nothing here 🎉</p>}

        <div className="my-6 flex items-center justify-center gap-3 text-sm">
          <button disabled={page === 0} onClick={() => setPage(page - 1)} className="rounded bg-slate-800 px-3 py-1 disabled:opacity-30">
            ← Prev
          </button>
          <span className="text-slate-400">
            Page {page + 1} / {pages} · {list.length} people
          </span>
          <button disabled={page >= pages - 1} onClick={() => setPage(page + 1)} className="rounded bg-slate-800 px-3 py-1 disabled:opacity-30">
            Next →
          </button>
        </div>
      </div>
    </div>
  );
}
