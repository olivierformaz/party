@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Tapis Rouge
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js n'est pas installe : installez la version LTS depuis https://nodejs.org/fr/download
  echo   puis double-cliquez a nouveau sur DEMARRER-Windows.
  echo.
  pause
  exit /b 1
)
if not exist node_modules (
  echo   Installation des composants (une seule fois, il faut Internet^)...
  call npm install --omit=dev --no-audit --no-fund
)
node server.js
pause
