@echo off
setlocal EnableExtensions
title NutriBudget - Share Online
rem Share NutriBudget over the internet (Windows). Double-click this file.
rem It starts NutriBudget and a free Cloudflare link (no account). Close this window to stop sharing.
rem It installs Node.js (free, from nodejs.org) the first time if this computer does not have it.

rem 1. Go into the NutriBudget folder (the folder this file is in)
pushd "%~dp0"
if errorlevel 1 goto :nofolder
if not exist "server.js" goto :nofolder

rem Also look in the usual Node.js folders, so a fresh install works in this same window
set "PATH=%ProgramFiles%\nodejs;%LOCALAPPDATA%\Programs\nodejs;%PATH%"

rem 2. Is Node.js 22.5 or newer installed?
call :nodeok
if errorlevel 1 goto :installnode
goto :run

:nodeok
where node >nul 2>nul
if errorlevel 1 exit /b 1
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=5)?0:1)" >nul 2>nul
exit /b %errorlevel%

rem 3. If not, install the current Node.js LTS with winget (built into Windows 10 and 11)
:installnode
echo.
echo NutriBudget needs Node.js, which is free. This computer does not have it yet, or it is too old.
where winget >nul 2>nul
if errorlevel 1 goto :nowinget
echo Installing Node.js LTS now. This can take a few minutes.
echo If Windows asks "Do you want to allow this app to make changes to your device?", click Yes.
echo.
winget install --id OpenJS.NodeJS.LTS --exact --source winget --accept-package-agreements --accept-source-agreements
call :nodeok
if not errorlevel 1 goto :installed
rem An older Node.js LTS may already be installed: upgrade it
winget upgrade --id OpenJS.NodeJS.LTS --exact --source winget --accept-package-agreements --accept-source-agreements
call :nodeok
if errorlevel 1 goto :installfailed
:installed
echo.
echo Node.js is installed.
echo.
goto :run

:nowinget
echo.
echo This computer cannot install Node.js by itself, so your browser will open the Node.js download page.
echo   1. Click "Windows Installer" (the .msi file) and open it when it has downloaded.
echo   2. Click Next on every screen, then Finish.
echo   3. Double-click "Start NutriBudget (Windows).bat" again.
start "" "https://nodejs.org/en/download"
goto :pauseexit

:installfailed
echo.
echo Something went wrong: Node.js could not be installed.
echo This often happens on school or work laptops without administrator rights.
echo Ask your IT admin to install Node.js LTS from https://nodejs.org
echo If it was just installed, close this window and double-click this file again.
start "" "https://nodejs.org/en/download"
goto :pauseexit

:nofolder
echo.
echo Something went wrong: this file must stay inside the NutriBudget folder, next to server.js.
goto :pauseexit

rem 4. Share it online. This starts NutriBudget (or uses the copy already running), downloads the
rem    Cloudflare tunnel tool the first time, prints the public link and opens the Share with class page.
:run
echo Sharing NutriBudget online...
echo While this window is open, anyone with the link can open NutriBudget. Close this window to stop sharing.
echo.
node scripts\share.js --open
if errorlevel 1 echo.
if errorlevel 1 echo Online sharing stopped because of an error. The message above says what went wrong.
goto :pauseexit

:pauseexit

:pauseexit
echo.
pause
popd
exit /b
