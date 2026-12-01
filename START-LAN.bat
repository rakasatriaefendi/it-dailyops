@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (echo Jalankan SETUP.bat dahulu. & pause & exit /b 1)
.venv\Scripts\python.exe start.py --lan
pause
