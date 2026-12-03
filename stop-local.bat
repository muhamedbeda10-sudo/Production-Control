@echo off
cd /d "%~dp0"
call "local-config.bat" 2>nul
taskkill /FI "WINDOWTITLE eq ATC App (keep open)*" /T /F >nul 2>nul
taskkill /FI "WINDOWTITLE eq ATC Planning (keep open)*" /T /F >nul 2>nul
if exist "%PG_BIN%\pg_ctl.exe" "%PG_BIN%\pg_ctl.exe" -D "%PG_DATA%" stop -m fast >nul 2>nul
echo Stopped. Your data is kept - start-local.bat starts it again.
pause
