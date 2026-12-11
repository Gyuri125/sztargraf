"""Wikidata SPARQL access with a custom User-Agent and an on-disk cache."""
from __future__ import annotations

import hashlib
import json
import time
from pathlib import Path
from typing import Iterable

import requests

ENDPOINT = "https://query.wikidata.org/sparql"
USER_AGENT = "sztargraf/0.1 (https://github.com/Gyuri125/sztargraf; celebrity relationship graph)"
CACHE_DIR = Path(__file__).parent / ".cache"
WD = "http://www.wikidata.org/entity/"

# Occupations used for seed discovery: actor, singer, film director, model, television actor
DISCOVERY_OCCUPATIONS = ["Q33999", "Q177220", "Q2526255", "Q4610556", "Q10800557"]


def qid(uri: str) -> str:
    return uri.rsplit("/", 1)[-1]


def sparql(query: str, use_cache: bool = True, retries: int = 3) -> list[dict]:
    """Run a SPARQL query and return the bindings. Results are cached by query hash."""
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    key = hashlib.sha256(query.encode("utf-8")).hexdigest()[:24]
    cache_file = CACHE_DIR / f"{key}.json"
    if use_cache and cache_file.exists():
        return json.loads(cache_file.read_text(encoding="utf-8"))

    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            resp = requests.get(
                ENDPOINT,
                params={"query": query, "format": "json"},
                headers={"User-Agent": USER_AGENT, "Accept": "application/sparql-results+json"},
                timeout=90,
            )
            if resp.status_code == 429:
                time.sleep(int(resp.headers.get("Retry-After", "5")))
                continue
            resp.raise_for_status()
            bindings = resp.json()["results"]["bindings"]
            cache_file.write_text(json.dumps(bindings), encoding="utf-8")
            time.sleep(1)  # be polite
            return bindings
        except (requests.RequestException, KeyError, ValueError) as err:
            last_err = err
            time.sleep(2 ** attempt)
    raise RuntimeError(f"SPARQL query failed after {retries} attempts: {last_err}")


def _val(row: dict, name: str) -> str | None:
    return row[name]["value"] if name in row else None


def _chunks(items: list[str], size: int) -> Iterable[list[str]]:
    for i in range(0, len(items), size):
        yield items[i : i + size]


def discover_seeds(limit: int, min_sitelinks: int, use_cache: bool = True) -> list[str]:
    """Find the most widely-covered people (by sitelinks) with a relevant occupation."""
    occ = " ".join(f"wd:{o}" for o in DISCOVERY_OCCUPATIONS)
    query = f"""
    SELECT ?p ?links WHERE {{
      VALUES ?occ {{ {occ} }}
      ?p wdt:P106 ?occ ; wdt:P31 wd:Q5 ; wikibase:sitelinks ?links .
      FILTER(?links >= {min_sitelinks})
    }} ORDER BY DESC(?links) LIMIT {limit}
    """
    return [qid(_val(r, "p")) for r in sparql(query, use_cache)]


def fetch_people(ids: list[str], use_cache: bool = True) -> dict[str, dict]:
    """Basic info for people: label, birth year, image, sitelinks, occupations."""
    people: dict[str, dict] = {}
    for chunk in _chunks(sorted(set(ids)), 80):
        values = " ".join(f"wd:{i}" for i in chunk)
        query = f"""
        SELECT ?p ?label ?born ?img ?links (GROUP_CONCAT(DISTINCT ?occLabel; separator="|") AS ?occs) WHERE {{
          VALUES ?p {{ {values} }}
          ?p wikibase:sitelinks ?links .
          OPTIONAL {{ ?p wdt:P569 ?born }}
          OPTIONAL {{ ?p wdt:P18 ?img }}
          OPTIONAL {{ ?p wdt:P106 ?occ }}
          SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en,mul". ?p rdfs:label ?label . ?occ rdfs:label ?occLabel }}
        }} GROUP BY ?p ?label ?born ?img ?links
        """
        for r in sparql(query, use_cache):
            pid = qid(_val(r, "p"))
            born = _val(r, "born")
            img = _val(r, "img")
            people[pid] = {
                "id": pid,
                "name": _val(r, "label"),
                "birthYear": int(born[:4]) if born and born[:4].lstrip("-").isdigit() else None,
                "imageUrl": _commons_thumb(img) if img else None,
                "sitelinks": int(_val(r, "links")),
                "roles": sorted({o for o in (_val(r, "occs") or "").split("|") if o})[:5],
            }
    return people


def _commons_thumb(url: str, width: int = 200) -> str:
    return url.replace("http://", "https://") + f"?width={width}"


def fetch_relations(ids: list[str], use_cache: bool = True) -> list[dict]:
    """Spouse (P26), partner (P451) and child (P40) statements with start/end qualifiers."""
    out: list[dict] = []
    for chunk in _chunks(sorted(set(ids)), 60):
        values = " ".join(f"wd:{i}" for i in chunk)
        query = f"""
        SELECT ?a ?b ?kind ?start ?end ?endcause WHERE {{
          VALUES ?a {{ {values} }}
          {{
            ?a p:P26 ?st . ?st ps:P26 ?b . BIND("spouse" AS ?kind)
            OPTIONAL {{ ?st pq:P580 ?start }} OPTIONAL {{ ?st pq:P582 ?end }} OPTIONAL {{ ?st pq:P1534 ?endcause }}
          }} UNION {{
            ?a p:P451 ?st . ?st ps:P451 ?b . BIND("partner" AS ?kind)
            OPTIONAL {{ ?st pq:P580 ?start }} OPTIONAL {{ ?st pq:P582 ?end }} OPTIONAL {{ ?st pq:P1534 ?endcause }}
          }} UNION {{
            ?a wdt:P40 ?b . BIND("child" AS ?kind)
          }}
          FILTER(isIRI(?b))
        }}
        """
        for r in sparql(query, use_cache):
            start, end = _val(r, "start"), _val(r, "end")
            out.append(
                {
                    "a": qid(_val(r, "a")),
                    "b": qid(_val(r, "b")),
                    "kind": _val(r, "kind"),
                    "startYear": int(start[:4]) if start and start[:4].isdigit() else None,
                    "endYear": int(end[:4]) if end and end[:4].isdigit() else None,
                    "ended": bool(end or _val(r, "endcause")),
                }
            )
    return out
