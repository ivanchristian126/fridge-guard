@echo off
setlocal
title FridgeGuard Notifier - matikan
for %%I in ("%~dp0..") do set "NOTIFIER_DIR=%%~fI"

set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
if exist "%STARTUP%\FridgeGuard Notifier.vbs" del "%STARTUP%\FridgeGuard Notifier.vbs"

curl -s -m 3 http://127.0.0.1:8765/stop >nul 2>nul
timeout /t 2 /nobreak >nul
set "FG_JS=%NOTIFIER_DIR%\notifier.js"
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -and $_.CommandLine.ToLower().Contains($env:FG_JS.ToLower()) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }" >nul 2>nul

echo Notifier dimatikan dan tidak lagi jalan otomatis saat Windows menyala.
echo Untuk menyalakan lagi: double-click windows\pasang-otomatis.bat
pause
