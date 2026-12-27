@echo off
setlocal
title Strate 3D - Delier le bouton Windows
cd /d "%~dp0" || exit /b 1
echo Selectionne le dossier de l'extension a delier.
"%~dp0windows\StrateMaj.exe" --remove
set "result=%errorlevel%"
pause
exit /b %result%
