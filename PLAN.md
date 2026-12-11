# PLAN.md – Sztárgráf specification (for the Antigravity agent)

## Goal
A static, free (GitHub Pages + Actions) interactive graph of celebrity relationships: marriages, exes, partners, children.

## Rules for the agent
- Work phase by phase; each phase must end in a runnable, testable state.
- Wikidata requests need a custom `User-Agent` header and a local cache (`pipeline/.cache/`).
- A failed ETL run must never overwrite a good `web/public/data/graph.json` (schema validation + `--dry-run`).
- `vite.config.ts`: `base: '/sztargraf/'`.
- Do not scrape tabloid sites; use only Wikidata + `data/overrides.json`.
- All code, comments, docs and UI text in English.

## Data model
Node: `id` (Q-ID), `name`, `roles[]`, `birthYear`, `imageUrl`, `wikiUrl`, `sitelinks`.
Edge: `source`, `target`, `type` ∈ `spouse | ex_spouse | partner | ex_partner | parent_child`, `startYear?`, `endYear?`, `sharedChildren?[{id?, name, birthYear}]`.
An end date (P582) makes the edge `ex_*`. Non-famous children are a `sharedChildren` attribute, not nodes (option: "Show all children").

Wikidata: P26 spouse, P451 unmarried partner, P40 child, P22/P25 father/mother, P106 occupation, P18 image, P580/P582 start/end time.
Noise filter: sitelinks ≥ 25–30, or `seeds.json` + 2–3 hop BFS.

## Phases
1. **Skeleton + mock data** ✅ (folders, README, .gitignore, 17-node mock `graph.json`)
2. **Python ETL**: `fetch_wikidata.py`, `build_graph.py`, `--limit`, `--dry-run`, cache, pydantic schema validation, overrides merge.
3. **Frontend**: Vite + React + TS + Tailwind, `react-force-graph-2d`, dark theme, round lazy-loaded avatars, color-coded edges, quick search, 1–2 hop focus.
4. **Sidebar + filters + pathfinder**: timeline, children grouped by partner, edge-type toggles, BFS shortest-path highlight (`utils/graphAlgo.ts`).
5. **CI/CD**: `update-data.yml` (weekly cron + manual) → ETL → commit → build → Pages deploy in one workflow (commits made with `GITHUB_TOKEN` don't trigger other workflows); `deploy-pages.yml` on push. Permissions: `contents: write`, `pages: write`, `id-token: write`.

## Color codes
spouse green solid · ex_spouse red dashed · partner/ex_partner orange · parent_child blue arrow.
