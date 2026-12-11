import type { GraphEdge, GraphFile, GraphNode } from "../types";

export type Adjacency = Map<string, Set<string>>;

export function buildAdjacency(edges: GraphEdge[]): Adjacency {
  const adj: Adjacency = new Map();
  const add = (a: string, b: string) => {
    if (!adj.has(a)) adj.set(a, new Set());
    adj.get(a)!.add(b);
  };
  for (const e of edges) {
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

/** Fresh copies (the force graph mutates nodes/links) restricted to `ids`. */
export function subgraph(data: GraphFile, ids: Set<string>): { nodes: GraphNode[]; links: GraphEdge[] } {
  return {
    nodes: data.nodes.filter((n) => ids.has(n.id)).map((n) => ({ ...n })),
    links: data.edges.filter((e) => ids.has(e.source) && ids.has(e.target)).map((e) => ({ ...e })),
  };
}

/** The `count` best-connected famous people, as the default overview. */
export function topNodes(data: GraphFile, adj: Adjacency, count: number): Set<string> {
  const ranked = [...data.nodes]
    .filter((n) => (adj.get(n.id)?.size ?? 0) > 0)
    .sort((a, b) => (adj.get(b.id)!.size + b.sitelinks / 50) - (adj.get(a.id)!.size + a.sitelinks / 50));
  return new Set(ranked.slice(0, count).map((n) => n.id));
}
