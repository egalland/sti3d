@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
for %%P in (py.exe) do set "launcher=%%~$PATH:P"
for %%P in (python.exe) do set "python=%%~$PATH:P"
if defined launcher (
    "%launcher%" -3.13 -I -B "%~dp0install.py"
) else if defined python (
    "%python%" -I -B "%~dp0install.py"
) else (
    echo Python 3.13 est introuvable.
    goto error
)
if errorlevel 1 goto error
echo Dans le menu Demarrer, ouvre Strate 3D puis Associer la X2D.
echo Sur le site prive, ouvre Journal puis Relier ce PC.
pause
exit /b 0

:error
echo Verifie Python 3.13 et les fichiers extraits. Consulte Lire-moi.md.
pause
exit /b 1
