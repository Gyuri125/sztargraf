@echo off
rem Starts the Sztargraf dev site and opens it in the default browser.
title Sztargraf dev server
cd /d "%~dp0web"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get it from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Installing dependencies, first run only...
  call npm install
  if errorlevel 1 (
    echo npm install failed.
    pause
    exit /b 1
  )
)

echo.
echo Starting Sztargraf at http://localhost:5173/sztargraf/
echo Close this window to stop the server.
echo.
start "" "http://localhost:5173/sztargraf/"
call npm run dev -- --port 5173 --strictPort
pause
