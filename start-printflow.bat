@echo off
title PrintFlow - Print Shop Server
cd /d "%~dp0"

echo ==================================================
echo   PrintFlow - Local Front-Page Automation System
echo ==================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not in PATH.
  echo Please install Node.js v20+ LTS from https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [1/3] Installing server dependencies...
  call npm install --no-audit --no-fund
)

if not exist "client\node_modules" (
  echo [2/3] Installing client dependencies...
  call npm --prefix client install --no-audit --no-fund
)

if not exist "dist\server\index.js" (
  echo [3/3] Building PrintFlow...
  call npm run build
) else if not exist "client\dist\index.html" (
  echo [3/3] Building frontend...
  call npm run build:client
)

echo.
echo Starting PrintFlow on http://127.0.0.1:4000 ...
echo Owner Dashboard will open in your browser automatically.
echo Press Ctrl+C in this window to stop the server.
echo.

start "" cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:4000/admin"
node dist\server\index.js
pause
