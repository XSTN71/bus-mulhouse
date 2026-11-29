@echo off
cd /d "%~dp0"
python serveur.py %*
if errorlevel 1 pause
