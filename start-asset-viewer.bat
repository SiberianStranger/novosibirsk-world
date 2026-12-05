@echo off
setlocal
where python.exe >nul 2>nul
if errorlevel 1 goto use_py
python -B "%~dp0tools\viewer\assets\server.py" --open %*
goto check
:use_py
py -3 -B "%~dp0tools\viewer\assets\server.py" --open %*
:check
if errorlevel 1 pause
endlocal
