@echo off
setlocal
title FridgeGuard Notifier - pasang otomatis
for %%I in ("%~dp0..") do set "NOTIFIER_DIR=%%~fI"
cd /d "%NOTIFIER_DIR%"
echo ==================================================
echo  FridgeGuard Notifier: jalan otomatis di background
echo ==================================================
echo.

where node >nul 2>nul
if errorlevel 1 goto tanpanode

if not exist "node_modules\mqtt\package.json" (
  echo Menginstall dependency, tunggu sebentar...
  call npm install --no-audit --no-fund
)

echo Mematikan notifier lama kalau ada...
curl -s -m 3 http://127.0.0.1:8765/stop >nul 2>nul
timeout /t 2 /nobreak >nul
set "FG_JS=%NOTIFIER_DIR%\notifier.js"
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -and $_.CommandLine.ToLower().Contains($env:FG_JS.ToLower()) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }" >nul 2>nul
curl -s -m 2 http://127.0.0.1:8765/ >nul 2>nul
if not errorlevel 1 goto masihjalan

set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
> "%STARTUP%\FridgeGuard Notifier.vbs" echo CreateObject("WScript.Shell").Run "wscript.exe ""%~dp0start-tersembunyi.vbs""", 0, False
echo Didaftarkan: notifier akan jalan sendiri setiap Windows menyala.

echo Menyalakan notifier sekarang...
wscript.exe "%~dp0start-tersembunyi.vbs"
timeout /t 5 /nobreak >nul
curl -s -m 3 http://127.0.0.1:8765/ >nul 2>nul
if errorlevel 1 goto gagal

echo.
echo BERHASIL. Notifier jalan di background tanpa jendela terminal.
echo - Status : http://localhost:8765
echo - Log    : notifier\data\notifier.log
echo - Matikan: double-click windows\hapus-otomatis.bat
start "" http://localhost:8765
echo.
pause
exit /b 0

:tanpanode
echo Node.js belum terpasang. Install dulu dari https://nodejs.org (versi LTS), lalu jalankan file ini lagi.
pause
exit /b 1

:masihjalan
echo.
echo Masih ada notifier lain yang jalan, kemungkinan di jendela terminal "npm start".
echo Tutup dulu jendela terminal itu (atau tekan Ctrl+C di sana), lalu jalankan file ini lagi.
pause
exit /b 1

:gagal
echo.
echo GAGAL: notifier tidak menyala. Isi log:
if exist "data\notifier.log" type "data\notifier.log"
pause
exit /b 1
