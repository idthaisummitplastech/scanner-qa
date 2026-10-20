@echo off
title System-QGate Dev Server
echo ================================================
echo   Starting System-QGate...
echo ================================================
echo.
cd /d "%~dp0"
npm.cmd run dev
pause
