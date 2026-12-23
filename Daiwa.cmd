@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

if "%~1"=="" goto menu
if /I "%~1"=="aktif" goto aktif
if /I "%~1"=="start" goto aktif
if /I "%~1"=="dev" goto dev
if /I "%~1"=="stop" goto stop
if /I "%~1"=="status" goto status
if /I "%~1"=="logs" goto logs
if /I "%~1"=="deploy" goto deploy
if /I "%~1"=="setup" goto setup

echo Penggunaan: Daiwa.cmd [aktif^|dev^|stop^|status^|logs^|deploy^|setup]
exit /b 2

:menu
call npm run manage
exit /b %errorlevel%

:aktif
call npm start
exit /b %errorlevel%

:dev
call npm run dev
exit /b %errorlevel%

:stop
call npm run stop
exit /b %errorlevel%

:status
call npm run status
exit /b %errorlevel%

:logs
call npm run logs
exit /b %errorlevel%

:deploy
call npm run deploy-commands
exit /b %errorlevel%

:setup
call npm run setup
exit /b %errorlevel%
