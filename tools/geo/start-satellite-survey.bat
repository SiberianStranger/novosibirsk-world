@echo off
setlocal
cd /d "%~dp0..\.."
python -B -X utf8 "%~dp0satellite_survey.py" %*
if errorlevel 1 pause
