@echo off
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
  python -m venv .venv
) else (
  py -3 -m venv .venv
)
if errorlevel 1 goto fail
.venv\Scripts\python.exe -m pip install -r requirements.txt
if errorlevel 1 goto fail
echo Setup berhasil. Jalankan START-LOCAL.bat terlebih dahulu.
pause
exit /b 0
:fail
echo Setup gagal. Pastikan Python 3.11 atau 3.12 atau 3.13 dan internet tersedia.
pause
exit /b 1
