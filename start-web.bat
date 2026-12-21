@echo off
rem DELTA BANG web: installs, builds and starts the server on http://localhost:8080
rem Needs Node.js 20 or newer (https://nodejs.org).
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get it from https://nodejs.org & pause & exit /b 1)
if not exist node_modules call npm install || (pause & exit /b 1)
call npm run build || (pause & exit /b 1)
start "" http://localhost:8080
call npm start
pause
