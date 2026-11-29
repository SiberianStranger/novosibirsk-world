@echo off
setlocal
cd /d "%~dp0..\.."
python -B -X utf8 "%~dp0panorama_archive.py" %*
set "archive_result=%errorlevel%"
if "%~1"=="" if not "%archive_result%"=="0" pause
exit /b %archive_result%
