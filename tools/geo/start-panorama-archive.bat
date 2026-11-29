@echo off
setlocal
cd /d "%~dp0..\.."
python -B -X utf8 "%~dp0panorama_archive.py" %*
if errorlevel 1 pause
