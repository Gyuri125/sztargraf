"""Build web/public/data/graph.json from Wikidata (+ data/overrides.json).

Usage:
    python pipeline/build_graph.py --limit 100 --dry-run
    python pipeline/build_graph.py --limit 300 --hops 1 --min-sitelinks 30
"""
from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal, Optional

from pydantic import BaseModel, ValidationError, model_validator

ROOT = Path(__file__).resolve().parent.parent
OUT_FILE = ROOT / "web" / "public" / "data" / "graph.json"
SEEDS_FILE = ROOT / "data" / "seeds.json"
OVERRIDES_FILE = ROOT / "data" / "overrides.json"

EdgeType = Literal["spouse", "ex_spouse", "partner", "ex_partner", "parent_child"]


# ---------- schema ----------
class Child(BaseModel):
    id: Optional[str] = None
    name: str
    birthYear: Optional[int] = None


class Node(BaseModel):
    id: str
    name: str
    roles: list[str] = []
    birthYear: Optional[int] = None
    imageUrl: Optional[str] = None
    wikiUrl: Optional[str] = None
    sitelinks: int = 0


class Edge(BaseModel):
    source: str
    target: str
    type: EdgeType
    startYear: Optional[int] = None
    endYear: Optional[int] = None
    sharedChildren: Optional[list[Child]] = None
    note: Optional[str] = None


class Meta(BaseModel):
    generatedAt: str
    nodeCount: int
    edgeCount: int
    mock: bool = False


class Graph(BaseModel):
    meta: Meta
    nodes: list[Node]
    edges: list[Edge]

    @model_validator(mode="after")
    def _check(self) -> "Graph":
        ids = {n.id for n in self.nodes}
        if len(ids) != len(self.nodes):
            raise ValueError("duplicate node ids")
        for e in self.edges:
            if e.source not in ids or e.target not in ids:
                raise ValueError(f"edge references unknown node: {e.source} -> {e.target}")
        if self.meta.nodeCount != len(self.nodes) or self.meta.edgeCount != len(self.edges):
            raise ValueError("meta counts do not match data")
        return self


# ---------- build ----------
def build(
    people: dict[str, dict], relations: list[dict], min_sitelinks: int, min_birth_year: int | None = None
) -> tuple[list[Node], list[Edge]]:
    famous = {
        i: p
        for i, p in people.items()
        if p["sitelinks"] >= min_sitelinks
        and p.get("name")
        and (min_birth_year is None or (p.get("birthYear") is not None and p["birthYear"] >= min_birth_year))
    }

    children_of: dict[str, set[str]] = defaultdict(set)
    for r in relations:
        if r["kind"] == "child":
            children_of[r["a"]].add(r["b"])

    edges: dict[tuple, Edge] = {}
    for r in relations:
        a, b = r["a"], r["b"]
        if r["kind"] == "child":
            if a in famous and b in famous:
                edges[("parent_child", a, b)] = Edge(source=a, target=b, type="parent_child")
            continue
        if a not in famous or b not in famous or a == b:
            continue
        etype = ("ex_" if r["ended"] else "") + r["kind"]
        s, t = sorted((a, b))
        key = (etype, s, t, r["startYear"])
        if key in edges:
            continue
        shared_ids = children_of[a] & children_of[b]
        shared = [
            Child(id=c if c in famous else None, name=people[c]["name"], birthYear=people[c].get("birthYear"))
            for c in sorted(shared_ids)
            if c in people and people[c].get("name") and c not in famous
        ]
        shared.sort(key=lambda c: (c.birthYear or 9999, c.name))
        edges[key] = Edge(
            source=a, target=b, type=etype, startYear=r["startYear"], endYear=r["endYear"],
            sharedChildren=shared or None,
        )

    nodes = [
        Node(
            id=p["id"], name=p["name"], roles=p["roles"], birthYear=p["birthYear"],
            imageUrl=p["imageUrl"], sitelinks=p["sitelinks"],
            wikiUrl=f"https://www.wikidata.org/wiki/{p['id']}",
        )
        for p in famous.values()
    ]
    # drop isolated nodes (no edges) to keep the graph meaningful
    linked = {e.source for e in edges.values()} | {e.target for e in edges.values()}
    nodes = [n for n in nodes if n.id in linked]
    return nodes, list(edges.values())


def apply_overrides(nodes: list[Node], edges: list[Edge], path: Path) -> tuple[list[Node], list[Edge]]:
    if not path.exists():
        return nodes, edges
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    by_id = {n.id: n for n in nodes}
    for raw in data.get("nodes", []):
        n = Node(**raw)
        by_id[n.id] = n
    remove = {(r["source"], r["target"], r.get("type")) for r in data.get("removeEdges", [])}
    kept = [
        e for e in edges
        if not any(e.source == s and e.target == t and (ty is None or e.type == ty) for s, t, ty in remove)
    ]
    kept += [Edge(**raw) for raw in data.get("edges", [])]
    return list(by_id.values()), kept


def make_graph(nodes: list[Node], edges: list[Edge]) -> Graph:
    return Graph(
        meta=Meta(
            generatedAt=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            nodeCount=len(nodes), edgeCount=len(edges), mock=False,
        ),
        nodes=sorted(nodes, key=lambda n: -n.sitelinks),
        edges=edges,
    )


def write_atomic(graph: Graph, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(graph.model_dump_json(indent=1, exclude_none=True), encoding="utf-8")
    tmp.replace(path)


# ---------- main ----------
def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--limit", type=int, default=100, help="extra seeds discovered by popularity (0 = only seeds.json)")
    ap.add_argument("--hops", type=int, default=1, help="BFS expansion hops from the seeds")
    ap.add_argument("--min-sitelinks", type=int, default=30, help="popularity threshold for nodes")
    ap.add_argument("--min-birth-year", type=int, default=1900, help="exclude historical figures born before this year (0 = no limit)")
    ap.add_argument("--min-nodes", type=int, default=10, help="refuse to write a graph smaller than this")
    ap.add_argument("--dry-run", action="store_true", help="validate and print stats, do not write")
    ap.add_argument("--no-cache", action="store_true")
    args = ap.parse_args(argv)

    import fetch_wikidata as wd  # local module (script dir is on sys.path)

    cache = not args.no_cache
    # Hand-picked seeds (Q-IDs or English names) always come first; discovery adds the most famous on top.
    raw_seeds = json.loads(SEEDS_FILE.read_text(encoding="utf-8-sig")) if SEEDS_FILE.exists() else []
    seeds = wd.resolve_names(raw_seeds, cache)
    print(f"{len(seeds)} curated seeds resolved from {len(raw_seeds)} entries", file=sys.stderr, flush=True)
    min_year = args.min_birth_year or None
    if args.limit > 0:
        print(f"discovering top {args.limit} modern celebrities (born >= {min_year or 'any'})", file=sys.stderr, flush=True)
        seeds += [
            s
            for s in wd.discover_seeds(args.limit, args.min_sitelinks, cache, min_birth_year=min_year or 1900)
            if s not in set(seeds)
        ]

    known: set[str] = set(seeds)
    frontier = list(seeds)
    relations: list[dict] = []
    people: dict[str, dict] = {}
    for hop in range(args.hops + 1):
        if not frontier:
            break
        rels = wd.fetch_relations(frontier, cache)
        relations += rels
        found = {r["b"] for r in rels} | {r["a"] for r in rels}
        new = sorted(found - known)
        known |= found
        people.update(wd.fetch_people(list(set(frontier) | set(new)), cache))
        # only famous, non-child neighbours are expanded in the next hop
        frontier = [i for i in new if people.get(i, {}).get("sitelinks", 0) >= args.min_sitelinks]
        print(f"hop {hop}: {len(rels)} relations, next frontier {len(frontier)}", file=sys.stderr)

    nodes, edges = build(people, relations, args.min_sitelinks, min_birth_year=min_year)
    nodes, edges = apply_overrides(nodes, edges, OVERRIDES_FILE)
    try:
        graph = make_graph(nodes, edges)
    except ValidationError as err:
        print(f"VALIDATION FAILED, keeping existing graph.json:\n{err}", file=sys.stderr)
        return 2

    print(f"graph: {graph.meta.nodeCount} nodes, {graph.meta.edgeCount} edges")
    if graph.meta.nodeCount < args.min_nodes:
        print(f"too few nodes (< {args.min_nodes}); not writing", file=sys.stderr)
        return 3
    if args.dry_run:
        print("dry run: nothing written")
        return 0
    write_atomic(graph, OUT_FILE)
    print(f"wrote {OUT_FILE}")
    return 0


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).parent))
    raise SystemExit(main())
