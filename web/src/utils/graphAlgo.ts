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

/** Compute connected components sorted largest-first. */
function connectedComponents(nodes: GraphNode[], adj: Adjacency): string[][] {
  const seen = new Set<string>();
  const comps: string[][] = [];
  for (const n of nodes) {
    if (seen.has(n.id) || (adj.get(n.id)?.size ?? 0) === 0) continue;
    const comp = [n.id];
    seen.add(n.id);
    for (let i = 0; i < comp.length; i++) {
      for (const nb of adj.get(comp[i]) ?? []) {
        if (!seen.has(nb)) {
          seen.add(nb);
          comp.push(nb);
        }
      }
    }
    comps.push(comp);
  }
  comps.sort((a, b) => b.length - a.length);
  return comps;
}

/**
 * Pick up to `count` people for the overview by expanding cleanly inside the largest
 * connected celebrity web first (so 50 / 150 views form cohesive, zoomed-in networks instead of
 * scattered 2-person islands pushing the camera far out).
 */
export function topNodes(data: GraphFile, adj: Adjacency, count: number): Set<string> {
  if (count >= data.nodes.length) {
    return new Set(data.nodes.filter((n) => (adj.get(n.id)?.size ?? 0) > 0).map((n) => n.id));
  }

  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const scoreNode = (id: string) => {
    const n = byId.get(id);
    if (!n) return 0;
    const deg = adj.get(id)?.size ?? 0;
    const entBonus = isEntertainmentNode(n) ? 1.0 : 0.35;
    return (deg * 28 + n.sitelinks) * entBonus;
  };

  const comps = connectedComponents(data.nodes, adj);
  const picked = new Set<string>();

  for (const comp of comps) {
    if (picked.size >= count) break;
    // Skip tiny disconnected pairs when showing compact overviews (<= 150)
    if (count <= 150 && comp.length < 4 && picked.size > 0) break;

    if (comp.length <= count - picked.size) {
      // If the whole cluster is small and entertainment-heavy, include it together
      const bestInComp = Math.max(...comp.map(scoreNode));
      if (bestInComp < 120 && count <= 150 && picked.size >= Math.floor(count * 0.7)) continue;
      for (const id of comp) picked.add(id);
      continue;
    }

    // Large component (e.g. main Hollywood/Music web): grow via priority BFS from its top hub
    const start = [...comp].sort((a, b) => scoreNode(b) - scoreNode(a))[0];
    picked.add(start);
    const frontier = new Set<string>(adj.get(start) ?? []);

    while (picked.size < count && frontier.size > 0) {
      // Pick the highest-scoring neighbor on the frontier
      let bestId = "";
      let bestScore = -1;
      for (const id of frontier) {
        if (picked.has(id)) {
          frontier.delete(id);
          continue;
        }
        const s = scoreNode(id);
        if (s > bestScore) {
          bestScore = s;
          bestId = id;
        }
      }
      if (!bestId) break;
      frontier.delete(bestId);
      picked.add(bestId);
      for (const nb of adj.get(bestId) ?? []) {
        if (!picked.has(nb)) frontier.add(nb);
      }
    }
  }

  return picked;
}
