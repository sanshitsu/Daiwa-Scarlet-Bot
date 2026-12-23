@echo off
chcp 65001 >nul
title Sinkronisasi Slash Command — Daiwa Scarlet Bot
cd /d "%~dp0"

echo [INFO] Mendaftarkan seluruh Slash Commands ke Discord...
call npm run deploy-commands
echo.
pause
