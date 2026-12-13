@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
  python open_preview.py
) else (
  py -3 open_preview.py
)
if errorlevel 1 pause
