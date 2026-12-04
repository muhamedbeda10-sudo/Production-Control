@echo off
cd /d "%~dp0"
call "%~dp0local-config.bat" 2>nul
if not defined PLANNER_PORT set "PLANNER_PORT=8765"
rem  stopped by the port each one listens on (scripts\stop-local.ps1); Planning
rem  is left running while it builds a plan, unless you say so
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\stop-local.ps1" -PlannerPort %PLANNER_PORT% -KeepAppIfBusy
if errorlevel 2 (
  choice /C YN /N /M "Planning is building right now. Stop it anyway? The build will be lost. [Y/N] "
  if errorlevel 2 ( echo Nothing was stopped: the app and Planning are still running. Run stop-local.bat again when the build is done. & pause & exit /b 0 )
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\stop-local.ps1" -PlannerPort %PLANNER_PORT% -Force
)
if exist "%PG_BIN%\pg_ctl.exe" "%PG_BIN%\pg_ctl.exe" -D "%PG_DATA%" stop -m fast >nul 2>nul
echo Stopped. Your data is kept - start-local.bat starts it again.
pause
