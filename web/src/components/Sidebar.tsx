import { useMemo } from "react";
import { DEFAULT_FOCUS, EDGE_STYLE, type Child, type GraphEdge, type GraphFile, type GraphNode } from "../types";

interface Props {
  data: GraphFile;
  nodeId: string;
  focused: boolean;
  onSelect: (id: string) => void;
  onFocus: (id: string) => void;
  onClose: () => void;
}

const formatYears = (e: GraphEdge) => {
  if (e.startYear && e.endYear) return e.startYear === e.endYear ? `${e.startYear}` : `${e.startYear}–${e.endYear}`;
  if (e.startYear) return e.type.startsWith("ex_") ? `${e.startYear}–?` : `${e.startYear}–present`;
  if (e.endYear) return `until ${e.endYear}`;
  return e.type.startsWith("ex_") ? "dates unknown" : "current";
};

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
}

export default function Sidebar({ data, nodeId, focused, onSelect, onFocus, onClose }: Props) {
  const info = useMemo(() => {
    const byId = new Map(data.nodes.map((n) => [n.id, n]));
    const node = byId.get(nodeId)!;
    const childrenOf = (id: string) =>
      new Set(data.edges.filter((e) => e.type === "parent_child" && e.source === id).map((e) => e.target));

    const myKids = childrenOf(nodeId);
    const parents = data.edges
      .filter((e) => e.type === "parent_child" && e.target === nodeId)
      .map((e) => byId.get(e.source)!)
      .filter(Boolean);

    const allRelations = data.edges
      .filter((e) => e.type !== "parent_child" && (e.source === nodeId || e.target === nodeId))
      .map((e) => {
        const otherId = e.source === nodeId ? e.target : e.source;
        const other = byId.get(otherId)!;
        const theirKids = childrenOf(otherId);
        const famousKids = [...myKids].filter((k) => theirKids.has(k)).map((k) => byId.get(k)!);
        return { edge: e, other, famousKids, listedKids: e.sharedChildren ?? [] };
      });

    const currentRelations = allRelations
      .filter((r) => !r.edge.type.startsWith("ex_"))
      .sort((a, b) => (a.edge.type === "spouse" ? -1 : 1) - (b.edge.type === "spouse" ? -1 : 1));

    const pastRelations = allRelations
      .filter((r) => r.edge.type.startsWith("ex_"))
      .sort((a, b) => (b.edge.endYear ?? b.edge.startYear ?? 0) - (a.edge.endYear ?? a.edge.startYear ?? 0));

    // Combine every known child (famous nodes + edge sharedChildren + node.children) without double-counting.
    const kidNames = new Set<string>();
    const attachedFamous = new Set<string>();
    const attachedNames = new Set<string>();

    for (const r of allRelations) {
      r.famousKids.forEach((k) => {
        attachedFamous.add(k.id);
        attachedNames.add(k.name);
        kidNames.add(k.name);
      });
      r.listedKids.forEach((k) => {
        attachedNames.add(k.name);
        kidNames.add(k.name);
      });
    }

    const otherFamousKids = [...myKids].filter((k) => !attachedFamous.has(k)).map((k) => byId.get(k)!);
    otherFamousKids.forEach((k) => kidNames.add(k.name));

    const otherListedKids: Child[] = (node.children ?? []).filter((c) => !attachedNames.has(c.name));
    otherListedKids.forEach((c) => kidNames.add(c.name));

    const uniquePartners = new Set(allRelations.map((r) => r.other.id)).size;
    const totalKids = Math.max(kidNames.size, node.childrenCount ?? 0);

    return {
      node,
      parents,
      currentRelations,
      pastRelations,
      otherFamousKids,
      otherListedKids,
      kidCount: totalKids,
      namedKidCount: kidNames.size,
      partnerCount: uniquePartners,
    };
  }, [data, nodeId]);

  const { node } = info;
  const Person = ({ n }: { n: GraphNode }) => (
    <button className="font-medium text-sky-300 hover:underline" onClick={() => onSelect(n.id)}>
      {n.name}
    </button>
  );

  const lifeLine = node.birthYear
    ? node.deathYear
      ? `${node.birthYear} – ${node.deathYear}`
      : `Born ${node.birthYear}`
    : "Birth year unknown";

  return (
    <aside className="absolute right-0 top-0 z-10 h-full w-[23rem] max-w-full overflow-y-auto animate-slide-in glass border-l border-slate-800 p-4 text-sm shadow-2xl">
      <button onClick={onClose} className="float-right rounded px-2 text-slate-400 hover:bg-slate-800" aria-label="Close">
        ✕
      </button>

      <div className="flex items-center gap-3">
        {node.imageUrl ? (
          <img
            src={node.imageUrl}
            alt=""
            referrerPolicy="no-referrer"
            className="h-20 w-20 shrink-0 rounded-full border-2 border-slate-700 object-cover"
            style={{ objectPosition: `${(node.imageFocus ?? DEFAULT_FOCUS).x * 100}% ${(node.imageFocus ?? DEFAULT_FOCUS).y * 100}%` }}
          />
        ) : (
          <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full border-2 border-slate-700 bg-slate-800 text-xl font-semibold text-slate-400">
            {initials(node.name)}
          </div>
        )}
        <div className="min-w-0">
          <h2 className="text-lg font-semibold leading-tight">{node.name}</h2>
          <p className="text-xs text-slate-400">{lifeLine}</p>
          {node.roles.length > 0 && <p className="truncate text-xs text-slate-500">{node.roles.slice(0, 3).join(" · ")}</p>}
        </div>
      </div>

      {/* Clear at-a-glance status pill */}
      <div className="mt-3">
        {info.currentRelations.length > 0 ? (
          <div className="space-y-1.5">
            {info.currentRelations.map((r, i) => {
              const isMarried = r.edge.type === "spouse";
              return (
                <div
                  key={i}
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    isMarried
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                      : "border-pink-500/40 bg-pink-500/10 text-pink-200"
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    <span className={`inline-block h-2 w-2 rounded-full ${isMarried ? "bg-emerald-400" : "bg-pink-400"}`} />
                    <span>{isMarried ? "Married to" : "Partner:"}</span>
                    <Person n={r.other} />
                  </div>
                  <div className="mt-0.5 text-[11px] opacity-80">{formatYears(r.edge)}</div>
                  {(r.famousKids.length > 0 || r.listedKids.length > 0) && (
                    <div className="mt-1 text-[11px] text-slate-200">
                      <span className="text-slate-400">Children ({r.famousKids.length + r.listedKids.length}): </span>
                      {r.famousKids.map((k, j) => (
                        <span key={k.id}>
                          {j > 0 && ", "}
                          <Person n={k} />
                        </span>
                      ))}
                      {r.famousKids.length > 0 && r.listedKids.length > 0 && ", "}
                      {r.listedKids.map((k) => k.name + (k.birthYear ? ` (${k.birthYear})` : "")).join(", ")}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-1.5 text-xs text-slate-400">
            {node.deathYear ? `Deceased (${node.deathYear})` : "No current partner listed on Wikidata"}
          </div>
        )}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        {[
          [info.partnerCount, "partners"],
          [info.kidCount, "children"],
          [node.sitelinks, "wiki langs"],
        ].map(([v, l]) => (
          <div key={l as string} className="rounded-lg bg-slate-900/90 py-2">
            <div className="text-lg font-semibold">{v}</div>
            <div className="text-[11px] text-slate-400">{l}</div>
          </div>
        ))}
      </div>

      <div className="mt-3 flex gap-2">
        {!focused && (
          <button onClick={() => onFocus(node.id)} className="flex-1 rounded-lg bg-sky-600 py-1.5 font-medium hover:bg-sky-500">
            Open family tree
          </button>
        )}
        {node.wikiUrl && (
          <a href={node.wikiUrl} target="_blank" rel="noreferrer" className="flex-1 rounded-lg bg-slate-800 py-1.5 text-center hover:bg-slate-700">
            Wikidata ↗
          </a>
        )}
      </div>

      {info.parents.length > 0 && (
        <p className="mt-4 text-xs text-slate-300">
          <span className="text-slate-500">Parents: </span>
          {info.parents.map((p, i) => (
            <span key={p.id}>
              {i > 0 && ", "}
              <Person n={p} />
            </span>
          ))}
        </p>
      )}

      {info.pastRelations.length > 0 && (
        <>
          <h3 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Past relationships ({info.pastRelations.length})
          </h3>
          <ul className="space-y-2.5">
            {info.pastRelations.map((r, i) => (
              <li key={i} className="border-l-2 pl-3" style={{ borderColor: EDGE_STYLE[r.edge.type].color }}>
                <div className="flex items-baseline justify-between gap-2">
                  <Person n={r.other} />
                  <span className="shrink-0 text-[11px] text-slate-400">{formatYears(r.edge)}</span>
                </div>
                <div className="text-[11px] text-slate-500">{EDGE_STYLE[r.edge.type].label}</div>
                {(r.famousKids.length > 0 || r.listedKids.length > 0) && (
                  <div className="mt-1 text-xs text-slate-300">
                    <span className="text-slate-500">Children ({r.famousKids.length + r.listedKids.length}): </span>
                    {r.famousKids.map((k, j) => (
                      <span key={k.id}>
                        {j > 0 && ", "}
                        <Person n={k} />
                      </span>
                    ))}
                    {r.famousKids.length > 0 && r.listedKids.length > 0 && ", "}
                    {r.listedKids.map((k) => k.name + (k.birthYear ? ` (${k.birthYear})` : "")).join(", ")}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {(info.otherFamousKids.length > 0 || info.otherListedKids.length > 0) && (
        <>
          <h3 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-slate-500">Other children</h3>
          <ul className="space-y-1 text-xs text-slate-300">
            {info.otherFamousKids.map((k) => (
              <li key={k.id}>
                <Person n={k} />
                {k.birthYear && <span className="text-slate-500"> ({k.birthYear})</span>}
              </li>
            ))}
            {info.otherListedKids.map((k, i) => (
              <li key={`${k.name}-${i}`}>
                <span>{k.name}</span>
                {k.birthYear && <span className="text-slate-500"> ({k.birthYear})</span>}
                {k.otherParentName && (
                  <span className="text-slate-500">
                    {" "}
                    · with{" "}
                    {k.otherParentId ? (
                      <button className="text-sky-300 hover:underline" onClick={() => onSelect(k.otherParentId!)}>
                        {k.otherParentName}
                      </button>
                    ) : (
                      k.otherParentName
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {info.kidCount > info.namedKidCount && (
        <p className="mt-2 text-[11px] text-slate-500">
          Wikidata reports {info.kidCount} total children ({info.kidCount - info.namedKidCount} unnamed on Wikidata).
        </p>
      )}
    </aside>
  );
}
