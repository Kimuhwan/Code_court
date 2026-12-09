@echo off
setlocal
cd /d "%~dp0" || goto failed
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 24 or newer with npm, then launch again.
  goto failed
)
set "NEXT_TELEMETRY_DISABLED=1"
if exist "node_modules\.code-court-ready" if exist ".next\BUILD_ID" goto serve
echo First launch: installing packages and building Code Court...
call npm.cmd ci --include=dev --no-audit --no-fund
if errorlevel 1 goto failed
call npm.cmd run build
if errorlevel 1 goto failed
type nul >"node_modules\.code-court-ready"
:serve
if not defined PORT set "PORT=3000"
echo Open the Local address printed below in your browser. Keep this window open.
call npm.cmd start
if not errorlevel 1 exit /b 0
:failed
echo Code Court could not start. Check the message above and README.txt.
pause
exit /b 1
