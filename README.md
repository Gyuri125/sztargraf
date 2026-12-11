# Sztárgráf

Who dated whom, who's whose ex, and how many kids came out of it. Sztárgráf is an interactive graph of celebrity relationships: pick a star, see their whole love life as a web of marriages, breakups and families, and hop from person to person.

Everything runs as a static site on GitHub Pages. The data comes from [Wikidata](https://www.wikidata.org/) and is refreshed automatically, with a small hand-edited file on top for the things Wikidata hasn't caught up with yet.

**Live site:** https://gyuri125.github.io/sztargraf/ *(once GitHub Pages is switched on)*

## What it does

- Search for a celebrity and explore their relationships one or two hops out, so you never get a giant hairball
- Edges are color-coded: marriages, exes, partners, parent–child
- Click through the web from one star to the next
- Coming soon: a sidebar with a relationship timeline and kids grouped by partner, plus a pathfinder that finds the shortest chain between any two stars

## How it works

```
Wikidata ──► pipeline/ (Python) ──► web/public/data/graph.json ──► web/ (React) ──► GitHub Pages
                 ▲
           data/overrides.json (manual fixes)
```

| Folder | What's in it |
| --- | --- |
| `pipeline/` | Python scripts that query Wikidata and build `graph.json` |
| `web/` | Vite + React + TypeScript + Tailwind frontend, drawn with `react-force-graph-2d` |
| `data/` | `seeds.json` (optional starting points) and `overrides.json` (manual corrections) |
| `.github/workflows/` | Scheduled data refresh and Pages deploy |
| `PLAN.md` | The full spec and roadmap |

## Running it locally

You'll need Python 3.10+ and Node 18+.

```bash
# 1. Build the data (the first run takes a few minutes, later runs use the cache)
python -m venv .venv
.venv/Scripts/pip install -r pipeline/requirements.txt   # Linux/macOS: .venv/bin/pip
.venv/Scripts/python pipeline/build_graph.py --limit 100 --dry-run   # drop --dry-run to write graph.json

# 2. Start the frontend
cd web
npm install
npm run dev
```

Handy options for the pipeline: `--hops` (how far to expand from the seeds), `--min-sitelinks` (how famous someone has to be to appear) and `--min-nodes` (refuse to overwrite the graph with something suspiciously small).

## Fixing or adding relationships

Wikidata sometimes lags behind the tabloids. Put corrections in `data/overrides.json` and they're merged in on every run:

```json
{
  "nodes": [],
  "edges": [{ "source": "Q35332", "target": "Q13909", "type": "ex_spouse", "startYear": 2014, "endYear": 2019 }],
  "removeEdges": [{ "source": "Q1", "target": "Q2", "type": "partner" }]
}
```

## Deploying

Go to Settings → Pages and set the source to **GitHub Actions**. The site is served from `/sztargraf/`, which is already configured in `web/vite.config.ts`.

## Data and credits

Relationship data is from Wikidata (CC0). Photos come from Wikimedia Commons and keep their own licenses. Relationship data is community-edited, so expect the odd gap or mistake.
