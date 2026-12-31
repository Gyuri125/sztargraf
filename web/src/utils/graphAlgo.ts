import type { EdgeType, GraphEdge, GraphFile, GraphNode } from "../types";

export type Adjacency = Map<string, Set<string>>;

const POLITICIAN_ROLES = new Set(["politician", "statesperson", "head of state", "head of government", "monarch"]);

export function isEntertainmentNode(n: GraphNode): boolean {
  if (!n.roles.length) return true;
  const hasEnt = n.roles.some((r) =>
    /actor|singer|musician|rapper|model|director|producer|comedian|athlete|football|basketball|tennis|racing|driver|boxer|presenter|socialite|songwriter|dancer/i.test(
      r,
    ),
  );
  if (hasEnt) return true;
  return !n.roles.every((r) => POLITICIAN_ROLES.has(r.toLowerCase()));
}

export function buildAdjacency(edges: GraphEdge[], allowedTypes?: Set<EdgeType>): Adjacency {
  const adj: Adjacency = new Map();
  const add = (a: string, b: string) => {
    if (!adj.has(a)) adj.set(a, new Set());
    adj.get(a)!.add(b);
  };
  for (const e of edges) {
    if (allowedTypes && !allowedTypes.has(e.type)) continue;
    add(e.source, e.target);
    add(e.target, e.source);
  }
  return adj;
}

/** All node ids within `hops` steps of `start` (including `start`). */
export function neighborhood(start: string, hops: number, adj: Adjacency): Set<string> {
  const seen = new Set([start]);
  let frontier = [start];
  for (let h = 0; h < hops; h++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const n of adj.get(id) ?? []) {
        if (!seen.has(n)) {
          seen.add(n);
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  return seen;
}

/** Shortest path between `start` and `end` via BFS, or null if disconnected. */
export function shortestPath(start: string, end: string, adj: Adjacency): string[] | null {
  if (start === end) return [start];
  const prev = new Map<string, string | null>([[start, null]]);
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i];
    for (const next of adj.get(cur) ?? []) {
      if (prev.has(next)) continue;
      prev.set(next, cur);
      if (next === end) {
        const path: string[] = [];
        for (let at: string | null = end; at !== null; at = prev.get(at) ?? null) path.push(at);
        return path.reverse();
      }
      queue.push(next);
    }
  }
  return null;
}

/** Fresh copies (the force graph mutates nodes/links) restricted to `ids` and `allowedTypes`. */
export function subgraph(
  data: GraphFile,
  ids: Set<string>,
  allowedTypes?: Set<EdgeType>,
): { nodes: GraphNode[]; links: GraphEdge[] } {
  const links = data.edges
    .filter((e) => ids.has(e.source) && ids.has(e.target) && (!allowedTypes || allowedTypes.has(e.type)))
    .map((e) => ({ ...e }));
  return {
    nodes: data.nodes.filter((n) => ids.has(n.id)).map((n) => ({ ...n })),
    links,
  };
}

/**
 * Pick up to `count` people for the overview by taking the top entertainment/sports hubs
 * and their immediate circles — producing clean, well-separated celebrity clusters instead of
 * one giant tangled hairball.
 */
export function topNodes(data: GraphFile, adj: Adjacency, count: number): Set<string> {
  if (count >= data.nodes.length) {
    return new Set(data.nodes.filter((n) => (adj.get(n.id)?.size ?? 0) > 0).map((n) => n.id));
  }

  const ranked = [...data.nodes]
    .filter((n) => (adj.get(n.id)?.size ?? 0) > 0)
    .sort((a, b) => {
      const sa = (adj.get(a.id)!.size * 22 + a.sitelinks) * (isEntertainmentNode(a) ? 1 : 0.3);
      const sb = (adj.get(b.id)!.size * 22 + b.sitelinks) * (isEntertainmentNode(b) ? 1 : 0.3);
      return sb - sa;
    });

  const picked = new Set<string>();
  for (const seed of ranked) {
    if (picked.size >= count) break;
    if (picked.has(seed.id)) continue;
    const neighbors = [...(adj.get(seed.id) ?? [])];
    if (neighbors.length === 0) continue;
    picked.add(seed.id);
    for (const nb of neighbors) {
      if (picked.size >= count) break;
      picked.add(nb);
    }
  }
  return picked;
}
