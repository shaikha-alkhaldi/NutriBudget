@echo off
setlocal EnableExtensions
title Reset NutriBudget demo
rem Resets NutriBudget to the starting demo data (demo@nutribudget.app / demo1234, 420 points).
rem Close the NutriBudget window first.

pushd "%~dp0"
if errorlevel 1 goto :nofolder
if not exist "server.js" goto :nofolder
set "PATH=%ProgramFiles%\nodejs;%LOCALAPPDATA%\Programs\nodejs;%PATH%"

echo Make sure the NutriBudget window is closed before you reset.
echo.
where node >nul 2>nul
if errorlevel 1 goto :nonode
node --disable-warning=ExperimentalWarning scripts\reset.js
goto :pauseexit

:nonode
echo Node.js is not installed yet. Double-click "Start NutriBudget (Windows).bat" first. It installs everything.
goto :pauseexit

:nofolder
echo Something went wrong: this file must stay inside the NutriBudget folder, next to server.js.
goto :pauseexit

:pauseexit
echo.
pause
popd
exit /b
