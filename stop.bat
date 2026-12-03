@echo off
rem Stops what listens on port 3000 (the app) and on 8765 (Planning, left running while it builds) - like stop-local.bat without its database or its question
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\stop-local.ps1"
pause
