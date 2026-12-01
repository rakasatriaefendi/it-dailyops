@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (echo Jalankan SETUP.bat dahulu. & pause & exit /b 1)
echo Hentikan web server dahulu (Ctrl+C pada terminal START).
set /p CONFIRM=Ketik YA jika web server sudah berhenti: 
if /i not "%CONFIRM%"=="YA" exit /b 1
.venv\Scripts\python.exe backup.py
pause
