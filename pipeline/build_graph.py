"""Build web/public/data/graph.json from Wikidata (+ data/overrides.json).

Usage:
    python pipeline/build_graph.py --limit 100 --dry-run
    python pipeline/build_graph.py --limit 1000 --hops 1 --min-sitelinks 20 --min-birth-year 1900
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
    otherParentId: Optional[str] = None
    otherParentName: Optional[str] = None


class Node(BaseModel):
    id: str
    name: str
    roles: list[str] = []
    birthYear: Optional[int] = None
    deathYear: Optional[int] = None
    imageUrl: Optional[str] = None
    wikiUrl: Optional[str] = None
    sitelinks: int = 0
    children: Optional[list[Child]] = None
    childrenCount: Optional[int] = None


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


# ---------- helpers ----------
def _ranges_overlap_or_incomplete(a: Edge, b: Edge) -> bool:
    """True when two Wikidata statements for the same (pair, type) describe the same relationship."""
    s1, e1 = a.startYear, a.endYear
    s2, e2 = b.startYear, b.endYear
    # Current relationships of the same type between the same pair are always duplicates.
    if not a.type.startswith("ex_"):
        return True
    # If either side is missing a start or end year and the known ends/starts don't contradict, merge them.
    if s1 is None or s2 is None:
        if e1 is not None and e2 is not None and abs(e1 - e2) > 2:
            return False
        return True
    if e1 is None or e2 is None:
        return abs(s1 - s2) <= 2
    # Both have full ranges: merge if they overlap (keep distinct remarriages like 2010-2012 & 2013-2016 separate).
    hi1, lo1 = max(s1, e1), min(s1, e1)
    hi2, lo2 = max(s2, e2), min(s2, e2)
    return lo1 <= hi2 and lo2 <= hi1


def _merge_edge_pair(a: Edge, b: Edge) -> Edge:
    starts = [y for y in (a.startYear, b.startYear) if y is not None]
    ends = [y for y in (a.endYear, b.endYear) if y is not None]
    return Edge(
        source=a.source,
        target=a.target,
        type=a.type,
        startYear=min(starts) if starts else None,
        endYear=max(ends) if ends else None,
        note=a.note or b.note,
    )


def _dedupe_edges(raw_edges: list[Edge]) -> list[Edge]:
    """Merge duplicate/overlapping Wikidata statements for the same pair and clean redundant partner/spouse pairs."""
    parent_edges: dict[tuple[str, str], Edge] = {}
    rel_edges: list[Edge] = []
    for e in raw_edges:
        if e.type == "parent_child":
            parent_edges[(e.source, e.target)] = e
        else:
            s, t = sorted((e.source, e.target))
            rel_edges.append(Edge(source=s, target=t, type=e.type, startYear=e.startYear, endYear=e.endYear, note=e.note))

    # Drop any current "partner" if the exact same pair already has a current "spouse"
    current_spouses = {(e.source, e.target) for e in rel_edges if e.type == "spouse"}
    rel_edges = [e for e in rel_edges if not (e.type == "partner" and (e.source, e.target) in current_spouses)]

    # Demote undated "partner" (missing both start & end) to "ex_partner" when either person has a
    # current spouse or a dated current partner with someone else (fixes stale Wikidata P451 entries).
    has_current_spouse: set[str] = set()
    has_dated_partner: set[str] = set()
    for e in rel_edges:
        if e.type == "spouse":
            has_current_spouse.add(e.source)
            has_current_spouse.add(e.target)
        elif e.type == "partner" and e.startYear is not None:
            has_dated_partner.add(e.source)
            has_dated_partner.add(e.target)

    normalized: list[Edge] = []
    for e in rel_edges:
        if (
            e.type == "partner"
            and e.startYear is None
            and e.endYear is None
            and (
                e.source in has_current_spouse
                or e.target in has_current_spouse
                or e.source in has_dated_partner
                or e.target in has_dated_partner
            )
        ):
            normalized.append(e.model_copy(update={"type": "ex_partner"}))
        else:
            normalized.append(e)

    # Merge overlapping or incomplete duplicate edges of the same (type, pair)
    groups: dict[tuple[str, str, str], list[Edge]] = defaultdict(list)
    for e in normalized:
        groups[(e.type, e.source, e.target)].append(e)

    merged: list[Edge] = []
    for _, items in groups.items():
        items.sort(key=lambda e: (e.startYear is None, e.startYear or 9999, e.endYear or 9999))
        bucket: list[Edge] = []
        for item in items:
            merged_into = False
            for idx, existing in enumerate(bucket):
                if _ranges_overlap_or_incomplete(existing, item):
                    bucket[idx] = _merge_edge_pair(existing, item)
                    merged_into = True
                    break
            if not merged_into:
                bucket.append(item)
        merged.extend(bucket)

    return list(parent_edges.values()) + merged


# ---------- build ----------
def build(
    people: dict[str, dict],
    relations: list[dict],
    min_sitelinks: int,
    min_birth_year: int | None = None,
    child_parents: dict[str, set[str]] | None = None,
) -> tuple[list[Node], list[Edge]]:
    # Primary famous people meeting popularity + birth year criteria
    famous: dict[str, dict] = {
        i: p
        for i, p in people.items()
        if p["sitelinks"] >= min_sitelinks
        and p.get("name")
        and (min_birth_year is None or (p.get("birthYear") is not None and p["birthYear"] >= min_birth_year))
    }

    # Combine P40 (parent -> child) and child's P22/P25 (child -> parents) for accurate parent-child sets
    children_of: dict[str, set[str]] = defaultdict(set)
    parents_of: dict[str, set[str]] = defaultdict(set)
    for r in relations:
        if r["kind"] == "child":
            children_of[r["a"]].add(r["b"])
            parents_of[r["b"]].add(r["a"])
    for cid, pids in (child_parents or {}).items():
        for pid in pids:
            children_of[pid].add(cid)
            parents_of[cid].add(pid)

    # Also include direct spouses (P26) and co-parents of famous stars even when they have fewer sitelinks
    # (e.g. Kenneth Petty for Nicki Minaj, Shivon Zilis for Elon Musk), as long as they have a name & aren't historical.
    def _eligible_leaf(pid: str) -> bool:
        p = people.get(pid)
        if not p or not p.get("name"):
            return False
        by = p.get("birthYear")
        if min_birth_year is not None and by is not None and by < min_birth_year:
            return False
        return True

    included: dict[str, dict] = dict(famous)
    for r in relations:
        if r["kind"] == "child":
            continue
        a, b = r["a"], r["b"]
        if a == b:
            continue
        is_coparent = bool(children_of[a] & children_of[b])
        if r["kind"] == "spouse" or is_coparent:
            if a in famous and b not in included and _eligible_leaf(b):
                included[b] = people[b]
            elif b in famous and a not in included and _eligible_leaf(a):
                included[a] = people[a]

    raw_edges: list[Edge] = []
    for r in relations:
        a, b = r["a"], r["b"]
        if r["kind"] == "child":
            if a in included and b in included:
                raw_edges.append(Edge(source=a, target=b, type="parent_child"))
            continue
        if a not in included or b not in included or a == b:
            continue
        # If either person is deceased, a relationship cannot be "current".
        d_a = included[a].get("deathYear")
        d_b = included[b].get("deathYear")
        ended = bool(r["ended"] or d_a is not None or d_b is not None)
        end_year = r["endYear"]
        if end_year is None and (d_a is not None or d_b is not None) and r["kind"] == "spouse" and not r["ended"]:
            end_year = min(y for y in (d_a, d_b) if y is not None)
        etype = ("ex_" if ended else "") + r["kind"]
        raw_edges.append(Edge(source=a, target=b, type=etype, startYear=r["startYear"], endYear=end_year))

    # Also ensure parent_child edges discovered via P22/P25 exist when both are included
    for cid, pids in parents_of.items():
        if cid in included:
            for pid in pids:
                if pid in included:
                    raw_edges.append(Edge(source=pid, target=cid, type="parent_child"))

    edges = _dedupe_edges(raw_edges)

    # Attach non-famous sharedChildren ONCE per couple (to the spouse/ex_spouse edge if one exists, else latest edge)
    pair_edges: dict[tuple[str, str], list[int]] = defaultdict(list)
    for idx, e in enumerate(edges):
        if e.type != "parent_child":
            pair_edges[tuple(sorted((e.source, e.target)))].append(idx)

    for (a, b), idxs in pair_edges.items():
        shared_ids = children_of[a] & children_of[b]
        shared = [
            Child(id=None, name=people[c]["name"], birthYear=people[c].get("birthYear"))
            for c in sorted(shared_ids)
            if c in people and people[c].get("name") and c not in included
        ]
        if not shared:
            continue
        shared.sort(key=lambda c: (c.birthYear or 9999, c.name))
        # Prefer spouse > ex_spouse > partner > ex_partner, then latest startYear
        rank = {"spouse": 4, "ex_spouse": 3, "partner": 2, "ex_partner": 1}
        best_idx = max(idxs, key=lambda i: (rank.get(edges[i].type, 0), edges[i].startYear or 0))
        edges[best_idx] = edges[best_idx].model_copy(update={"sharedChildren": shared})

    # Build Node objects including all non-famous children on each person (so single/co-parent kids never vanish)
    linked = {e.source for e in edges} | {e.target for e in edges}
    nodes: list[Node] = []
    for pid, p in included.items():
        if pid not in linked:
            continue
        non_famous_kids: list[Child] = []
        for cid in sorted(children_of[pid]):
            if cid in included:
                continue
            cp = people.get(cid)
            if not cp or not cp.get("name"):
                continue
            other_parents = [op for op in parents_of[cid] if op != pid and op in people and people[op].get("name")]
            other_id = other_parents[0] if other_parents else None
            other_name = people[other_id]["name"] if other_id else None
            non_famous_kids.append(
                Child(
                    id=None,
                    name=cp["name"],
                    birthYear=cp.get("birthYear"),
                    otherParentId=other_id if other_id in linked else None,
                    otherParentName=other_name,
                )
            )
        non_famous_kids.sort(key=lambda c: (c.birthYear or 9999, c.name))
        nodes.append(
            Node(
                id=p["id"],
                name=p["name"],
                roles=p["roles"],
                birthYear=p["birthYear"],
                deathYear=p.get("deathYear"),
                imageUrl=p["imageUrl"],
                sitelinks=p["sitelinks"],
                wikiUrl=f"https://www.wikidata.org/wiki/{p['id']}",
                children=non_famous_kids or None,
                childrenCount=p.get("childrenCount"),
            )
        )
    return nodes, edges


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
        if not any(
            ((e.source == s and e.target == t) or (e.source == t and e.target == s))
            and (ty is None or e.type == ty)
            for s, t, ty in remove
        )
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
        frontier = [i for i in new if people.get(i, {}).get("sitelinks", 0) >= args.min_sitelinks]
        print(f"hop {hop}: {len(rels)} relations, next frontier {len(frontier)}", file=sys.stderr, flush=True)

    # Fetch P22/P25 (father/mother) for all discovered children so shared children & co-parents always match
    child_ids = sorted({r["b"] for r in relations if r["kind"] == "child"})
    print(f"fetching parents (P22/P25) for {len(child_ids)} children", file=sys.stderr, flush=True)
    child_parents = wd.fetch_child_parents(child_ids, cache)

    # Make sure any newly discovered co-parent from P22/P25 has basic person info
    extra_parent_ids = sorted({pid for pids in child_parents.values() for pid in pids} - set(people))
    if extra_parent_ids:
        people.update(wd.fetch_people(extra_parent_ids, cache))

    # Fetch death year (P570) and children count (P1971) for all candidate people
    candidate_ids = sorted(
        i for i, p in people.items() if p.get("name") and (p["sitelinks"] >= args.min_sitelinks or i in known)
    )
    print(f"fetching death years & child counts for {len(candidate_ids)} people", file=sys.stderr, flush=True)
    extras = wd.fetch_person_extras(candidate_ids, cache)
    for pid, ex in extras.items():
        if pid in people:
            people[pid].update(ex)

    nodes, edges = build(people, relations, args.min_sitelinks, min_birth_year=min_year, child_parents=child_parents)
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
