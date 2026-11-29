@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0..\.."
python -B -X utf8 "%~dp0satellite_survey.py" %*
set "SURVEY_EXIT=%ERRORLEVEL%"
if not "%SURVEY_EXIT%"=="0" if "%~1"=="" pause
exit /b %SURVEY_EXIT%
