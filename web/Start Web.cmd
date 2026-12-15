@echo off
setlocal
cd /d "%~dp0"
where python.exe >nul 2>nul
if errorlevel 1 (
  py -3 -B serve.py --open
) else (
  python -B serve.py --open
)
if errorlevel 1 pause
