# Sztárgráf ⭐

Interactive graph of celebrity relationships: who dated whom, who is whose ex, and how many children they share. Data comes from the [Wikidata](https://www.wikidata.org/) SPARQL endpoint, plus manual corrections in `data/overrides.json`.

**Live site:** `https://<username>.github.io/sztargraf/` (after enabling GitHub Pages)

## Features (planned)
- Ego-graph / focus mode, quick search, predefined clusters
- Color-coded edges: married, ex-spouse, partner, parent–child
- Sidebar: chronological relationships, shared children grouped by partner
- Pathfinder between two celebrities (BFS)

## Structure
```
data/        seeds.json, overrides.json
pipeline/    Python ETL (Wikidata -> graph.json)
web/         Vite + React + TS + react-force-graph-2d
.github/     workflows (data refresh + Pages deploy)
PLAN.md      detailed spec and phases
```

## Development
```bash
# Data pipeline (coming soon)
pip install -r pipeline/requirements.txt
python pipeline/build_graph.py --limit 100 --dry-run

# Frontend (coming soon)
cd web && npm install && npm run dev
```

## GitHub Pages
Repo → Settings → Pages → Source: **GitHub Actions**. In `vite.config.ts` set `base: '/sztargraf/'`.

## Data and licensing
Wikidata (CC0). Images come from Wikimedia Commons under their own licenses. `graph.json` is currently **mock** data (`meta.mock: true`).
