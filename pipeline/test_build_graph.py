import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import pytest
from pydantic import ValidationError

import build_graph as bg


def person(i, name, links=100, born=1970):
    return {"id": i, "name": name, "sitelinks": links, "birthYear": born, "roles": ["actor"], "imageUrl": None}


PEOPLE = {
    "Q1": person("Q1", "A"),
    "Q2": person("Q2", "B"),
    "Q3": person("Q3", "Kid", links=2, born=2005),
    "Q4": person("Q4", "Loner"),
}
REL = [
    {"a": "Q1", "b": "Q2", "kind": "spouse", "startYear": 2000, "endYear": 2010, "ended": True},
    {"a": "Q2", "b": "Q1", "kind": "spouse", "startYear": 2000, "endYear": 2010, "ended": True},  # mirrored
    {"a": "Q1", "b": "Q3", "kind": "child", "startYear": None, "endYear": None, "ended": False},
    {"a": "Q2", "b": "Q3", "kind": "child", "startYear": None, "endYear": None, "ended": False},
]


def test_build_dedupes_and_adds_shared_children():
    nodes, edges = bg.build(PEOPLE, REL, min_sitelinks=30)
    assert {n.id for n in nodes} == {"Q1", "Q2"}  # kid below threshold, loner has no edges
    assert len(edges) == 1
    e = edges[0]
    assert e.type == "ex_spouse"
    assert [c.name for c in e.sharedChildren] == ["Kid"]


def test_validation_rejects_dangling_edge():
    nodes, edges = bg.build(PEOPLE, REL, 30)
    edges.append(bg.Edge(source="Q1", target="NOPE", type="spouse"))
    with pytest.raises(ValidationError):
        bg.make_graph(nodes, edges)


def test_existing_mock_graph_is_valid():
    import json

    raw = json.loads((bg.OUT_FILE).read_text(encoding="utf-8-sig"))
    bg.Graph(**raw)
