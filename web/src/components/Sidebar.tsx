import { useMemo } from "react";
import { DEFAULT_FOCUS, EDGE_STYLE, type GraphEdge, type GraphFile, type GraphNode } from "../types";

interface Props {
  data: GraphFile;
  nodeId: string;
  focused: boolean;
  onSelect: (id: string) => void;
  onFocus: (id: string) => void;
  onClose: () => void;
}

const years = (e: GraphEdge) =>
  e.startYear ? `${e.startYear}–${e.endYear ?? (e.type.startsWith("ex_") ? "?" : "present")}` : e.endYear ? `until ${e.endYear}` : "";

export default function Sidebar({ data, nodeId, focused, onSelect, onFocus, onClose }: Props) {
  const info = useMemo(() => {
    const byId = new Map(data.nodes.map((n) => [n.id, n]));
    const node = byId.get(nodeId)!;
    const childrenOf = (id: string) =>
      new Set(data.edges.filter((e) => e.type === "parent_child" && e.source === id).map((e) => e.target));

    const myKids = childrenOf(nodeId);
    const parents = data.edges.filter((e) => e.type === "parent_child" && e.target === nodeId).map((e) => byId.get(e.source)!);

    const relations = data.edges
      .filter((e) => e.type !== "parent_child" && (e.source === nodeId || e.target === nodeId))
      .map((e) => {
        const otherId = e.source === nodeId ? e.target : e.source;
        const other = byId.get(otherId)!;
        const theirKids = childrenOf(otherId);
        const famousKids = [...myKids].filter((k) => theirKids.has(k)).map((k) => byId.get(k)!);
        return { edge: e, other, famousKids, listedKids: e.sharedChildren ?? [] };
      })
      .sort((a, b) => (a.edge.startYear ?? 9999) - (b.edge.startYear ?? 9999));

    // Children counted once by name, across all partners.
    const kidNames = new Set<string>();
    const sharedFamous = new Set<string>();
    for (const r of relations) {
      r.famousKids.forEach((k) => {
        sharedFamous.add(k.id);
        kidNames.add(k.name);
      });
      r.listedKids.forEach((k) => kidNames.add(k.name));
    }
    const otherFamousKids = [...myKids].filter((k) => !sharedFamous.has(k)).map((k) => byId.get(k)!);
    otherFamousKids.forEach((k) => kidNames.add(k.name));

    const seen = new Set<string>();
    const unique = relations.filter((r) => (seen.has(r.other.id) ? false : (seen.add(r.other.id), true)));
    return { node, parents, relations, otherFamousKids, kidCount: kidNames.size, partnerCount: unique.length };
  }, [data, nodeId]);

  const { node } = info;
  const Person = ({ n }: { n: GraphNode }) => (
    <button className="text-sky-300 hover:underline" onClick={() => onSelect(n.id)}>
      {n.name}
    </button>
  );

  return (
    <aside className="absolute right-0 top-0 z-10 h-full w-[22rem] max-w-full overflow-y-auto animate-slide-in glass border-l border-slate-800 p-4 text-sm shadow-2xl">
      <button onClick={onClose} className="float-right rounded px-2 text-slate-400 hover:bg-slate-800" aria-label="Close">
        ✕
      </button>

      <div className="flex items-center gap-3">
        {node.imageUrl ? (
          <img
            src={node.imageUrl}
            alt=""
            className="h-20 w-20 rounded-full border-2 border-slate-700 object-cover"
            style={{ objectPosition: `${(node.imageFocus ?? DEFAULT_FOCUS).x * 100}% ${(node.imageFocus ?? DEFAULT_FOCUS).y * 100}%` }}
          />
        ) : (
          <div className="h-20 w-20 rounded-full bg-slate-800" />
        )}
        <div>
          <h2 className="text-lg font-semibold leading-tight">{node.name}</h2>
          <p className="text-xs text-slate-400">
            {node.birthYear ? `Born ${node.birthYear}` : "Birth year unknown"}
          </p>
          {node.roles.length > 0 && <p className="text-xs text-slate-500">{node.roles.slice(0, 3).join(" · ")}</p>}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
        {[
          [info.partnerCount, "partners"],
          [info.kidCount, "children"],
          [node.sitelinks, "wiki langs"],
        ].map(([v, l]) => (
          <div key={l as string} className="rounded-lg bg-slate-900 py-2">
            <div className="text-lg font-semibold">{v}</div>
            <div className="text-[11px] text-slate-400">{l}</div>
          </div>
        ))}
      </div>

      <div className="mt-3 flex gap-2">
        {!focused && (
          <button onClick={() => onFocus(node.id)} className="flex-1 rounded bg-sky-600 py-1.5 font-medium hover:bg-sky-500">
            Show their network
          </button>
        )}
        {node.wikiUrl && (
          <a href={node.wikiUrl} target="_blank" rel="noreferrer" className="flex-1 rounded bg-slate-800 py-1.5 text-center hover:bg-slate-700">
            Wikidata ↗
          </a>
        )}
      </div>

      {info.parents.length > 0 && (
        <p className="mt-4 text-slate-300">
          <span className="text-slate-500">Parents: </span>
          {info.parents.map((p, i) => (
            <span key={p.id}>
              {i > 0 && ", "}
              <Person n={p} />
            </span>
          ))}
        </p>
      )}

      <h3 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-slate-500">Relationship timeline</h3>
      {info.relations.length === 0 && <p className="text-slate-500">No known relationships.</p>}
      <ul className="space-y-3">
        {info.relations.map((r, i) => (
          <li key={i} className="border-l-2 pl-3" style={{ borderColor: EDGE_STYLE[r.edge.type].color }}>
            <div>
              <Person n={r.other} />
            </div>
            <div className="text-xs text-slate-400">
              {EDGE_STYLE[r.edge.type].label}
              {years(r.edge) && ` · ${years(r.edge)}`}
            </div>
            {(r.famousKids.length > 0 || r.listedKids.length > 0) && (
              <div className="mt-1 text-xs text-slate-300">
                <span className="text-slate-500">Children together ({r.famousKids.length + r.listedKids.length}): </span>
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

      {info.otherFamousKids.length > 0 && (
        <>
          <h3 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-slate-500">Other known children</h3>
          <p className="text-xs">
            {info.otherFamousKids.map((k, i) => (
              <span key={k.id}>
                {i > 0 && ", "}
                <Person n={k} />
              </span>
            ))}
          </p>
        </>
      )}
    </aside>
  );
}
