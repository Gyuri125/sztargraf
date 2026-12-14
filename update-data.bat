@echo off
rem Rebuilds web\public\data\graph.json from Wikidata (takes a few minutes; later runs use the cache).
title Sztargraf data update
cd /d "%~dp0"

if not exist .venv (
  echo Creating Python virtual environment...
  python -m venv .venv
  call .venv\Scripts\pip install -r pipeline\requirements.txt
)

rem Edit the numbers to taste: more --limit = more celebrities, lower --min-sitelinks = less famous people included.
.venv\Scripts\python pipeline\build_graph.py --limit 1000 --hops 1 --min-sitelinks 20 --min-birth-year 1900 --min-nodes 50
pause
