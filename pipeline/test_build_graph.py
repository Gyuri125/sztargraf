import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import pytest
from pydantic import ValidationError

import build_graph as bg


def person(i, name, links=100, born=1970, death=None):
    return {
        "id": i,
        "name": name,
        "sitelinks": links,
        "birthYear": born,
        "deathYear": death,
        "roles": ["actor"],
        "imageUrl": None,
    }


PEOPLE = {
    "Q1": person("Q1", "A"),
    "Q2": person("Q2", "B"),
    "Q3": person("Q3", "Kid", links=2, born=2005),
    "Q4": person("Q4", "Loner"),
    "Q5": person("Q5", "NonFamousSpouse", links=1, born=1975),
    "Q6": person("Q6", "DeadStar", links=90, born=1926, death=1962),
}
REL = [
    {"a": "Q1", "b": "Q2", "kind": "spouse", "startYear": 2000, "endYear": 2010, "ended": True},
    {"a": "Q2", "b": "Q1", "kind": "spouse", "startYear": 2001, "endYear": 2010, "ended": True},  # overlapping dup
    {"a": "Q1", "b": "Q3", "kind": "child", "startYear": None, "endYear": None, "ended": False},
    {"a": "Q1", "b": "Q5", "kind": "spouse", "startYear": 2015, "endYear": None, "ended": False},
    {"a": "Q1", "b": "Q6", "kind": "partner", "startYear": 1960, "endYear": None, "ended": False},  # deceased partner
]


def test_build_dedupes_merges_and_includes_spouse_and_kids():
    nodes, edges = bg.build(PEOPLE, REL, min_sitelinks=30, child_parents={"Q3": {"Q1", "Q2"}})
    assert {n.id for n in nodes} == {"Q1", "Q2", "Q5", "Q6"}  # loner dropped, non-famous spouse kept
    ex_ab = [e for e in edges if {e.source, e.target} == {"Q1", "Q2"}]
    assert len(ex_ab) == 1
    assert ex_ab[0].type == "ex_spouse"
    assert ex_ab[0].startYear == 2000 and ex_ab[0].endYear == 2010
    assert [c.name for c in ex_ab[0].sharedChildren] == ["Kid"]

    dead_rel = [e for e in edges if {e.source, e.target} == {"Q1", "Q6"}]
    assert len(dead_rel) == 1 and dead_rel[0].type == "ex_partner"


def test_validation_rejects_dangling_edge():
    nodes, edges = bg.build(PEOPLE, REL, 30)
    edges.append(bg.Edge(source="Q1", target="NOPE", type="spouse"))
    with pytest.raises(ValidationError):
        bg.make_graph(nodes, edges)


def test_existing_graph_is_valid():
    raw = json.loads(bg.OUT_FILE.read_text(encoding="utf-8-sig"))
    bg.Graph(**raw)
