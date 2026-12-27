@echo off
setlocal
title Strate 3D - Activer le bouton de mise a jour
cd /d "%~dp0" || exit /b 1
echo Selectionne le dossier de l'extension Strate 3D chargee dans Brave.
"%~dp0windows\StrateMaj.exe" --install
if errorlevel 1 (
  echo Installation interrompue.
  pause
  exit /b 1
)
echo Si tu as installe cette version, recharge une fois l'extension dans brave://extensions
pause
