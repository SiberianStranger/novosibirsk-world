@echo off
setlocal DisableDelayedExpansion
python "%~dp0tools\viewer\pastvu\server.py" --open
if errorlevel 1 (
  echo.
  pause
)
