# Sztárgráf

Who dated whom, who's whose ex, and how many kids came out of it. Sztárgráf is an interactive graph of celebrity relationships: pick a star, see their love life and family tree as a glowing web of marriages, breakups and children, and hop from person to person.

Everything runs as a static site on GitHub Pages. The data (3,000+ celebrities, spouses, and families) comes from [Wikidata](https://www.wikidata.org/) and is refreshed automatically every week via GitHub Actions, with a small hand-edited file on top for the things Wikidata hasn't caught up with yet.

**Live site:** https://gyuri125.github.io/sztargraf/

## What it does

- **Interactive search** (`/` shortcut, keyboard navigation, avatars & link counts) + quick-jump hubs
- **Click vs. double-click navigation**: single-click opens the profile sidebar (timeline, dates, shared children grouped by partner); double-click dives into that person's 1–3 hop family tree with browser-like **Back / Forward** history and breadcrumbs
- **Color-coded edge filters**: toggle Married, Ex-spouse, Partner, Ex-partner, and Parent → child layers on the fly
- **BFS Pathfinder**: find and animate the shortest relationship chain between any two celebrities
- **Photo review & crop debug tool** (`#/debug`): inspect every avatar, adjust crop focus sliders so heads aren't cut off, or reject bad photos

## How it works

```
Wikidata ──► pipeline/ (Python) ──► web/public/data/graph.json ──► web/ (React) ──► GitHub Pages
                 ▲
       data/seeds.json + overrides.json
```

| Folder / File | What's in it |
| --- | --- |
| `pipeline/` | Python scripts that query Wikidata, resolve curated seeds, and build `graph.json` |
| `web/` | Vite + React + TypeScript + Tailwind frontend, drawn with `react-force-graph-2d` |
| `data/` | `seeds.json` (curated celebrities) and `overrides.json` (manual corrections) |
| `.github/workflows/` | Weekly Wikidata refresh (`update-data.yml`) and Pages deploy (`deploy-pages.yml`) |
| `start.bat` / `update-data.bat` | One-click Windows launchers for local preview and data refresh |

## Running it locally

You'll need Python 3.10+ and Node 18+.

**Windows quick start:**
- Double-click **`start.bat`** to start the dev server and open `http://localhost:5173/sztargraf/`.
- Open **`http://localhost:5173/sztargraf/#/debug`** to review/crop photos (changes auto-save straight to `web/public/data/image_reviews.json`).
- Double-click **`update-data.bat`** whenever you want to re-fetch fresh data from Wikidata.

**Command line:**
```bash
# 1. Build the data
python -m venv .venv
.venv/Scripts/pip install -r pipeline/requirements.txt   # Linux/macOS: .venv/bin/pip
.venv/Scripts/python pipeline/build_graph.py --limit 300 --hops 1 --min-sitelinks 20 --min-nodes 50

# 2. Start the frontend
cd web
npm install
npm run dev
```

## Fixing or adding relationships

Add names or Wikidata Q-IDs to `data/seeds.json`, or put manual relationship fixes in `data/overrides.json`:

```json
{
  "nodes": [],
  "edges": [{ "source": "Q35332", "target": "Q13909", "type": "ex_spouse", "startYear": 2014, "endYear": 2019 }],
  "removeEdges": [{ "source": "Q1", "target": "Q2", "type": "partner" }]
}
```

## Deploying

Go to **Settings → Pages** in your GitHub repository and set the source to **GitHub Actions**. Every push to `main` (and the weekly Monday cron) builds and publishes automatically to `/sztargraf/`.

## Data and credits

Relationship data is from Wikidata (CC0). Photos come from Wikimedia Commons and keep their own licenses. Relationship data is community-edited, so expect the odd gap or mistake.
