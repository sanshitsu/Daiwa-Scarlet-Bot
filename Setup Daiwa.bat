@echo off
chcp 65001 >nul
title Setup Wizard — Daiwa Scarlet Bot
cd /d "%~dp0"

call npm run setup
echo.
pause
