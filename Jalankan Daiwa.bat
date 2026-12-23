@echo off
chcp 65001 >nul
title Daiwa Scarlet — Personal Assistant Discord Bot
cd /d "%~dp0"

echo ========================================================
echo   DAIWA SCARLET — Personal AI Assistant Discord Bot
echo ========================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js tidak ditemukan! Instal Node.js LTS dulu di https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [INFO] Menginstal dependensi pertama kali...
  call npm install
  if errorlevel 1 (
    echo [ERROR] Gagal menjalankan npm install.
    pause
    exit /b 1
  )
)

echo [INFO] Menyalakan Daiwa Scarlet...
echo [INFO] Biarkan jendela ini tetap terbuka. Tekan Ctrl+C untuk mematikan bot.
echo.

call npm start

echo.
echo [INFO] Daiwa Scarlet berhenti.
pause
