"""Wikidata SPARQL access with a custom User-Agent and an on-disk cache."""
from __future__ import annotations

import hashlib
import json
import sys
import time
from pathlib import Path
from typing import Iterable

import requests

ENDPOINT = "https://query.wikidata.org/sparql"
USER_AGENT = "sztargraf/0.1 (https://github.com/Gyuri125/sztargraf; celebrity relationship graph)"
CACHE_DIR = Path(__file__).parent / ".cache"
WD = "http://www.wikidata.org/entity/"

# Occupations used for seed discovery: modern entertainment & sports
# actor, film actor, TV actor, singer, rapper, musician, model,
# footballer, basketball player, tennis player, racing driver, F1 driver, athlete, comedian, TV presenter, film director
DISCOVERY_OCCUPATIONS = [
    "Q33999", "Q10800557", "Q10798782", "Q177220", "Q2252262", "Q639669", "Q4610556",
    "Q937857", "Q3665646", "Q10833314", "Q378622", "Q10841764", "Q2066131", "Q245068", "Q947873", "Q2526255",
]


def qid(uri: str) -> str:
    return uri.rsplit("/", 1)[-1]


def sparql(query: str, use_cache: bool = True, retries: int = 4) -> list[dict]:
    """Run a SPARQL query and return the bindings. Results are cached by query hash."""
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    key = hashlib.sha256(query.encode("utf-8")).hexdigest()[:24]
    cache_file = CACHE_DIR / f"{key}.json"
    if use_cache and cache_file.exists():
        return json.loads(cache_file.read_text(encoding="utf-8"))

    print(f"  [wikidata] query {key} ...", file=sys.stderr, flush=True)
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            resp = requests.get(
                ENDPOINT,
                params={"query": query, "format": "json"},
                headers={"User-Agent": USER_AGENT, "Accept": "application/sparql-results+json"},
                timeout=75,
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
            time.sleep(3 * (2 ** attempt))
    raise RuntimeError(f"SPARQL query failed after {retries} attempts: {last_err}")


def _val(row: dict, name: str) -> str | None:
    return row[name]["value"] if name in row else None


def _chunks(items: list[str], size: int) -> Iterable[list[str]]:
    for i in range(0, len(items), size):
        yield items[i : i + size]


def _is_qid(s: str) -> bool:
    return len(s) > 1 and s[0] == "Q" and s[1:].isdigit()


def resolve_names(entries: list[str], use_cache: bool = True) -> list[str]:
    """Turn a mixed list of Q-IDs and English names into Q-IDs.

    A name is resolved with the wbsearchentities API; among the top hits the *human*
    with the most Wikipedia sitelinks wins (so "Chris Hemsworth" is the actor, not a namesake).
    """
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    out: list[str] = []
    for entry in entries:
        entry = entry.strip()
        if not entry or entry.startswith("#"):
            continue
        if _is_qid(entry):
            out.append(entry)
            continue
        cache_file = CACHE_DIR / ("name_" + hashlib.sha256(entry.lower().encode()).hexdigest()[:20] + ".json")
        if use_cache and cache_file.exists():
            found = json.loads(cache_file.read_text(encoding="utf-8"))
        else:
            found = None
            failed = False
            try:
                hits = requests.get(
                    "https://www.wikidata.org/w/api.php",
                    params={"action": "wbsearchentities", "search": entry, "language": "en",
                            "type": "item", "limit": 6, "format": "json"},
                    headers={"User-Agent": USER_AGENT}, timeout=30,
                ).json().get("search", [])
                ids = [h["id"] for h in hits]
                if ids:
                    values = " ".join(f"wd:{i}" for i in ids)
                    rows = sparql(f"SELECT ?p ?links WHERE {{ VALUES ?p {{ {values} }} ?p wdt:P31 wd:Q5 ; wikibase:sitelinks ?links }}", use_cache)
                    humans = sorted(rows, key=lambda r: -int(_val(r, "links")))
                    found = qid(_val(humans[0], "p")) if humans else None
            except (requests.RequestException, ValueError, RuntimeError) as err:
                failed = True
                print(f"  could not resolve {entry!r}: {err}", file=sys.stderr)
            if not failed:
                cache_file.write_text(json.dumps(found), encoding="utf-8")
            time.sleep(0.3)
        if found:
            out.append(found)
        else:
            print(f"  unresolved name: {entry}", file=sys.stderr, flush=True)
    return out


def discover_seeds(limit: int, min_sitelinks: int, use_cache: bool = True, min_birth_year: int = 1900) -> list[str]:
    """Find the most widely-covered modern celebrities (by sitelinks) across entertainment & sports.

    One query per occupation (a single huge UNION tends to hit the 60s Wikidata timeout),
    filtered by birth year so historical figures/monarchs are excluded.
    """
    best: dict[str, int] = {}
    per_occ = min(limit, 300)
    for occ in DISCOVERY_OCCUPATIONS:
        query = f"""
        SELECT DISTINCT ?p ?links WHERE {{
          ?p wdt:P106 wd:{occ} ; wdt:P31 wd:Q5 ; wdt:P569 ?born ; wikibase:sitelinks ?links .
          FILTER(?links >= {min_sitelinks} && ?born >= "{min_birth_year}-01-01T00:00:00Z"^^xsd:dateTime)
        }} ORDER BY DESC(?links) LIMIT {per_occ}
        """
        try:
            rows = sparql(query, use_cache)
        except RuntimeError as err:  # skip an occupation that times out, keep the rest
            print(f"skipping occupation {occ}: {err}", file=sys.stderr, flush=True)
            continue
        for r in rows:
            best[qid(_val(r, "p"))] = int(_val(r, "links"))
    ranked = sorted(best, key=lambda k: -best[k])
    return ranked[:limit]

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


def fetch_person_extras(ids: list[str], use_cache: bool = True) -> dict[str, dict]:
    """Fetch death year (P570) and reported number of children (P1971) in large batches."""
    out: dict[str, dict] = {}
    for chunk in _chunks(sorted(set(ids)), 150):
        values = " ".join(f"wd:{i}" for i in chunk)
        query = f"""
        SELECT ?p (SAMPLE(?died) AS ?death) (MAX(?num) AS ?kids) WHERE {{
          VALUES ?p {{ {values} }}
          OPTIONAL {{ ?p wdt:P570 ?died }}
          OPTIONAL {{ ?p wdt:P1971 ?num }}
        }} GROUP BY ?p
        """
        for r in sparql(query, use_cache):
            pid = qid(_val(r, "p"))
            death = _val(r, "death")
            kids = _val(r, "kids")
            dyear = int(death[:4]) if death and death[:4].lstrip("-").isdigit() else None
            kcount = None
            if kids:
                try:
                    kcount = int(float(kids))
                except ValueError:
                    kcount = None
            if dyear is not None or kcount is not None:
                out[pid] = {"deathYear": dyear, "childrenCount": kcount}
    return out


def fetch_child_parents(child_ids: list[str], use_cache: bool = True) -> dict[str, set[str]]:
    """For each child Q-ID, fetch father (P22) and mother (P25) so shared children match even when one parent wasn't expanded."""
    parents: dict[str, set[str]] = {}
    for chunk in _chunks(sorted(set(child_ids)), 150):
        values = " ".join(f"wd:{i}" for i in chunk)
        query = f"""
        SELECT ?c ?parent WHERE {{
          VALUES ?c {{ {values} }}
          {{ ?c wdt:P22 ?parent }} UNION {{ ?c wdt:P25 ?parent }}
          FILTER(isIRI(?parent))
        }}
        """
        for r in sparql(query, use_cache):
            cid = qid(_val(r, "c"))
            pid = qid(_val(r, "parent"))
            parents.setdefault(cid, set()).add(pid)
    return parents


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
