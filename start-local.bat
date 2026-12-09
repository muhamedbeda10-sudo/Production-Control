@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"
title ATC - local run
rem ==========================================================================
rem  The whole app on this Windows computer, no Docker, no admin rights:
rem  Production-Control (http://localhost:3000) + its PostgreSQL (portable)
rem  + Planning (this repo's planner folder, opened at http://localhost:3000/planning/
rem  behind this app's sign-in). Paths: local-config.bat (made on first run).
rem ==========================================================================
if not exist "local-config.bat" (
  > "local-config.bat" (
    echo @echo off
    echo rem Paths of the local run - edit if your folders differ.
    echo set "ATC_ROOT=%~dp0.."
    echo set "PG_BIN=%%ATC_ROOT%%\tools\pgsql\bin"
    echo set "PG_DATA=%%ATC_ROOT%%\data\pg"
    echo set "PG_PORT=5432"
    echo set "PLANNER_PORT=8765"
  )
  echo Made local-config.bat with the default paths.
)
call "%~dp0local-config.bat"
rem an older local-config.bat may not name the planner's port
if not defined PLANNER_PORT set "PLANNER_PORT=8765"
rem LibreOffice unzipped beside the other tools: the planner builds its Excel files with it, no setting needed
if not defined SOFFICE if exist "%ATC_ROOT%\tools\LibreOffice\program\soffice.exe" set "SOFFICE=%ATC_ROOT%\tools\LibreOffice\program\soffice.exe"
rem the owner's sign-in: asked once, kept in local-config.bat
if not defined OWNER_EMAIL set /p "OWNER_EMAIL=The owner's email (your sign-in to the app): "
if not defined OWNER_EMAIL ( echo [ERROR] No owner email - put it in local-config.bat: set "OWNER_EMAIL=you@company.com" & pause & exit /b 1 )
findstr /c:"OWNER_EMAIL=%OWNER_EMAIL%" "%~dp0local-config.bat" >nul 2>nul || >> "%~dp0local-config.bat" echo set "OWNER_EMAIL=%OWNER_EMAIL%"
rem the planner is this repo's planner\ folder since 09-12 (D206). PLANNER_DIR in an older
rem local-config.bat names the old separate clone: its local data is copied over once, after
rem the step below has stopped the old planner (:copy_old_planner_data at the end)
set "OLD_PLANNER_DIR=%PLANNER_DIR%"
if not exist "%OLD_PLANNER_DIR%\97_App\data\atc.db" set "OLD_PLANNER_DIR=%ATC_ROOT%\planning-"
set "PLANNER_DIR=%~dp0planner"

echo ============================================
echo   ATC Production Control + Planning (local)
echo   http://localhost:3000
echo ============================================

where node >nul 2>nul || ( echo [ERROR] Node.js is missing - install Node.js LTS from https://nodejs.org & pause & exit /b 1 )
if not exist "%PG_BIN%\pg_ctl.exe" ( echo [ERROR] PostgreSQL not found in %PG_BIN% - unzip the PostgreSQL 16 binaries there, or fix PG_BIN in local-config.bat & pause & exit /b 1 )
if not exist "%PLANNER_DIR%\97_App\app.py" ( echo [ERROR] Planning not found in %PLANNER_DIR% - pull the latest code of this repo (the planner is its planner folder) & pause & exit /b 1 )

echo [1/8] Latest code from GitHub...
rem  a run left from before (its window closed, its server still up) is stopped
rem  first (before the pull and npm ci, which cannot replace files it holds),
rem  so the new one gets the ports; Planning busy building is kept
set "PLANNER_BUSY="
(call )
if exist "%~dp0scripts\stop-local.ps1" powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\stop-local.ps1" -PlannerPort %PLANNER_PORT% >nul
if errorlevel 2 set "PLANNER_BUSY=1"
if defined PLANNER_BUSY echo Planning is already running and building a plan - kept as it is.
rem  a busy planner runs from planner\: its code and library stay as they are this run
if defined PLANNER_BUSY echo The code is not pulled this run - run this again once the plan is built.
if not defined PLANNER_BUSY git pull --ff-only
if not defined PLANNER_BUSY if not exist "%PLANNER_DIR%\97_App\data\atc.db" if exist "%OLD_PLANNER_DIR%\97_App\data\atc.db" call :copy_old_planner_data

echo [2/8] Database (PostgreSQL on port %PG_PORT%)...
if not exist "%PG_DATA%\PG_VERSION" (
  if not exist "%PG_DATA%" mkdir "%PG_DATA%"
  "%PG_BIN%\initdb.exe" -D "%PG_DATA%" -U atc -E UTF8 --locale=C --auth=trust >nul || ( echo [ERROR] initdb failed & pause & exit /b 1 )
)
"%PG_BIN%\pg_isready.exe" -h 127.0.0.1 -p %PG_PORT% >nul 2>nul
if errorlevel 1 (
  "%PG_BIN%\pg_ctl.exe" -D "%PG_DATA%" -l "%PG_DATA%\server.log" -o "-p %PG_PORT% -c listen_addresses=127.0.0.1" -w start >nul || ( echo [ERROR] PostgreSQL did not start - see %PG_DATA%\server.log & pause & exit /b 1 )
)
"%PG_BIN%\psql.exe" -h 127.0.0.1 -p %PG_PORT% -U atc -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='atc'" | findstr 1 >nul || "%PG_BIN%\createdb.exe" -h 127.0.0.1 -p %PG_PORT% -U atc atc

echo [3/8] Settings (.env)...
if not exist ".env" (
  for /f %%s in ('powershell -NoProfile -Command "[guid]::NewGuid().ToString('N')+[guid]::NewGuid().ToString('N')"') do set "SECRET1=%%s"
  for /f %%s in ('powershell -NoProfile -Command "[guid]::NewGuid().ToString('N')+[guid]::NewGuid().ToString('N')"') do set "SECRET2=%%s"
)
if not exist ".env" (
  > ".env" (
    echo DATABASE_URL=postgresql://atc@127.0.0.1:%PG_PORT%/atc
    echo DIRECT_URL=postgresql://atc@127.0.0.1:%PG_PORT%/atc
    echo APP_URL=http://localhost:3000
    echo PLANNER_INTERNAL_URL=http://127.0.0.1:%PLANNER_PORT%
    echo AI_SECRET=%SECRET1%
    echo AUTOMATIONS_TICK_SECRET=%SECRET2%
    echo # ANTHROPIC_API_KEY=sk-ant-...   the AI assistant's key
  )
)
rem the key the planner reads this app's machines and week's plan with (added to an older .env too)
findstr /b /c:"PLANNING_SHARED_KEY=" ".env" >nul 2>nul
if errorlevel 1 (
  for /f %%s in ('powershell -NoProfile -Command "[guid]::NewGuid().ToString('N')+[guid]::NewGuid().ToString('N')"') do >> ".env" echo PLANNING_SHARED_KEY=%%s
)
for /f "usebackq tokens=1,* delims==" %%a in (".env") do if "%%a"=="PLANNING_SHARED_KEY" set "PLANNING_KEY=%%b"

echo [4/8] Packages...
for /f %%h in ('powershell -NoProfile -Command "(Get-FileHash package-lock.json).Hash"') do set "LOCKHASH=%%h"
set "OLDHASH="
if exist "node_modules\.lock-hash" set /p OLDHASH=<"node_modules\.lock-hash"
if not "%LOCKHASH%"=="%OLDHASH%" (
  call npm ci || ( echo [ERROR] npm ci failed & pause & exit /b 1 )
  > "node_modules\.lock-hash" echo %LOCKHASH%
)

echo [5/8] Database tables (migrations)...
call npx prisma migrate deploy || ( echo [ERROR] migrations failed & pause & exit /b 1 )
rem the client follows the schema even when the packages did not change (npm ci skipped)
call npx prisma generate || ( echo [ERROR] prisma generate failed & pause & exit /b 1 )

echo [6/8] Build (only when the code changed)...
rem  the last commit outside planner\ (a planner-only change needs no app build)
for /f %%c in ('git log -1 --format^=%%H -- . ":!planner"') do set "APP_COMMIT=%%c"
set "BUILT="
if exist ".next\.built-commit" set /p BUILT=<".next\.built-commit"
if not exist ".next\BUILD_ID" set "BUILT="
if not "%APP_COMMIT%"=="%BUILT%" (
  call npm run build || ( echo [ERROR] build failed & pause & exit /b 1 )
  > ".next\.built-commit" echo %APP_COMMIT%
)

echo [7/8] The owner account...
set "MAKE_OWNER="
if not exist "owner-login.txt" set "MAKE_OWNER=1"
rem an owner made by an older run under the stand-in address moves to the real one
if exist "owner-login.txt" findstr /c:"owner@atc.local" "owner-login.txt" >nul 2>nul && set "MAKE_OWNER=1"
if defined MAKE_OWNER (
  node --env-file=.env scripts\create-owner.mjs "%OWNER_EMAIL%" Owner > owner-login.txt || ( echo [ERROR] The owner account was not made & type owner-login.txt & pause & exit /b 1 )
)
type owner-login.txt

echo [8/8] Starting Planning and the app...
if not exist "%PLANNER_DIR%\.venv\Scripts\python.exe" (
  echo Planning: first setup ^(Python packages^)...
  pushd "%PLANNER_DIR%"
  where py >nul 2>nul && (py -3.13 -m venv .venv) || (python -m venv .venv)
  if not exist ".venv\Scripts\python.exe" ( echo [ERROR] Python 3.13 not found - install it from python.org & popd & pause & exit /b 1 )
  ".venv\Scripts\python.exe" -m pip install -r requirements.txt || ( echo [ERROR] pip install failed & rmdir /s /q .venv & popd & pause & exit /b 1 )
  popd
)
rem the nesting engine: fetched until it is there, never reported running without it
if not exist "%PLANNER_DIR%\97_App\engine\nestbolt\nestbolt.exe" (
  echo Planning: getting the nesting engine ^(nestbolt^)...
  pushd "%PLANNER_DIR%"
  ".venv\Scripts\python.exe" 97_App\tools\get_nestbolt.py
  popd
)
if not exist "%PLANNER_DIR%\97_App\engine\nestbolt\nestbolt.exe" ( echo [ERROR] The nesting engine was not downloaded - %PLANNER_DIR%\97_App\engine\nestbolt\nestbolt.exe is missing. Pull the latest planning code and run this again. & pause & exit /b 1 )
if not exist "%PLANNER_DIR%\97_App\data\atc.db" (
  if not exist "%PLANNER_DIR%\97_App\data" mkdir "%PLANNER_DIR%\97_App\data"
  copy "%PLANNER_DIR%\deploy\seed_atc.db" "%PLANNER_DIR%\97_App\data\atc.db" >nul
)
if not defined PLANNER_BUSY start "ATC Planning (keep open)" /min cmd /c "cd /d "%PLANNER_DIR%\97_App" && set ATC_HOST=127.0.0.1&& set ATC_PORT=%PLANNER_PORT%&& set ATC_APP_URL=http://127.0.0.1:3000&& set PLANNING_SHARED_KEY=%PLANNING_KEY%&& "%PLANNER_DIR%\.venv\Scripts\python.exe" app.py --no-browser"
start "ATC App (keep open)" /min cmd /c "cd /d "%~dp0" && npx next start -p 3000"

powershell -NoProfile -Command "for($i=0;$i -lt 60;$i++){ try { if((Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 http://localhost:3000/login).StatusCode -eq 200){ exit 0 } } catch {}; Start-Sleep 2 }; exit 1"
if errorlevel 1 ( echo [ERROR] The app did not answer - look at the "ATC App" window & pause & exit /b 1 )
start "" http://localhost:3000
echo.
echo Running: http://localhost:3000  - Planning is the first entry of the menu.
echo Sign in with owner-login.txt. To stop everything: stop-local.bat (the data stays).
pause
exit /b 0

:copy_old_planner_data
rem the old clone's library database, plans and backups; only files planner\ does not have yet
echo Planning: copying its local data from "%OLD_PLANNER_DIR%" ...
for %%d in ("97_App\data" 90_Plans 98_Backup) do if exist "%OLD_PLANNER_DIR%\%%~d" robocopy "%OLD_PLANNER_DIR%\%%~d" "%PLANNER_DIR%\%%~d" /E /XC /XN /XO /NFL /NDL /NJH /NJS >nul
exit /b 0
